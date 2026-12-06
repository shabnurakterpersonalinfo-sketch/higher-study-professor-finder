#!/usr/bin/env bash
# Launch features, end to end, on a freshly seeded database (run before or instead of smoke.sh,
# which changes the seeded student's plan). Same requirements as smoke.sh.
#   API=http://localhost:4000/api/v1 ./test/smoke-launch.sh
set -uo pipefail
API=${API:-http://localhost:4000/api/v1}
PW=${SEED_PASSWORD:-Password123!}
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "  ✓ $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  ✗ $1  -- $2"; }
expect() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "expected $2 got $3 $(head -c 300 /tmp/hs_body)"; fi; }
eq()     { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "expected '$2' got '$3'"; fi; }
req() {
  local m=$1 p=$2 t=$3 d=${4:-}
  if [ -n "$d" ]; then curl -s -o /tmp/hs_body -w '%{http_code}' -X "$m" "$API$p" -H "Authorization: Bearer $t" -H 'Content-Type: application/json' -d "$d"
  else curl -s -o /tmp/hs_body -w '%{http_code}' -X "$m" "$API$p" -H "Authorization: Bearer $t"; fi
}
body() { cat /tmp/hs_body; }
j() { node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const o=JSON.parse(s);const v=eval('o'+process.argv[1]);console.log(typeof v==='object'?JSON.stringify(v):v)})" "$1"; }
get() { curl -s "$API$1" -H "Authorization: Bearer $2"; }
ip() { echo "198.51.100.$((RANDOM % 250 + 1))"; }
login() { curl -s "$API/auth/login" -H "X-Forwarded-For: $(ip)" -H 'Content-Type: application/json' -d "{\"email\":\"$1\",\"password\":\"${2:-$PW}\"}" | j .accessToken; }
upload() { curl -s -o /tmp/hs_body -w '%{http_code}' -X POST "$API$1" -H "Authorization: Bearer $2" "${@:3}"; }

GU=$(login ahmed.rahman@buet.ac.bd); AD=$(login admin.support@higherstudy.bd)
GUID=$(get /auth/me "$GU" | j .id)
T=$(mktemp -d)

echo "Public landing data"
s=$(curl -s -o /tmp/hs_body -w '%{http_code}' "$API/public/stats"); expect "stats without signing in" 200 "$s"
eq "counts universities and the curated scholarships" "16 8" "$(body | j '.universities+" "+o.scholarships')"

echo "Programme explorer"
s=$(req POST /programs/search "$GU" '{}'); expect "search" 200 "$s"
eq "all seeded programmes" 6 "$(body | j .total)"
eq "filter by degree" 6 "$(get /programs/facets "$GU" | j '.degreeLevels.reduce((a,b)=>a+b.count,0)')"
s=$(req POST /programs/search "$GU" '{"q":"computer","degreeLevel":"PhD","countries":["United States"],"sort":"tuition","maxTuitionBdt":100000000}'); expect "combined filters" 200 "$s"
s=$(req POST /programs/search "$GU" '{"countries":["France"]}'); expect "unknown country rejected" 400 "$s"

echo "Professors: metrics sort"
s=$(req POST /professors/search "$GU" '{"sort":"active","countries":["United States"],"activeOnly":false}'); expect "sort by recent publications" 200 "$s"

echo "Scholarships"
s=$(req GET /scholarships "$GU"); expect "list" 200 "$s"
eq "8 curated, closed rounds marked" "8 CLOSED" "$(body | j '.length+" "+o.find(s=>s.slug==="chevening").state')"
SCH=$(body | j '.find(s=>s.slug==="chevening").id')
s=$(req PUT "/scholarships/$SCH/track" "$GU" '{"status":"INTERESTED"}'); expect "follow" 200 "$s"
eq "shows under Following" "Chevening Scholarships INTERESTED" "$(get '/scholarships?show=tracked' "$GU" | j '.map(s=>s.name+" "+s.myTrack.status).join()')"
s=$(req PUT "/scholarships/$SCH/track" "$GU" '{"status":"WON"}'); expect "unknown status rejected" 400 "$s"
s=$(req POST /scholarships "$GU" '{}'); expect "students can't edit the list" 403 "$s"
s=$(req PATCH "/scholarships/$SCH" "$AD" '{"deadline":"2027-10-05T00:00:00.000Z","cycle":"2028-29","markVerified":true}'); expect "admin updates the next round" 200 "$s"
eq "now open again" OPEN "$(get /scholarships "$GU" | j '.find(s=>s.slug==="chevening").state')"

echo "Document vault (Starter)"
printf '%%PDF-1.7\n%% test transcript\n' > $T/transcript.pdf
printf '<html><script>alert(1)</script>' > $T/fake.pdf
s=$(upload /documents "$GU" -F kind=TRANSCRIPT -F "title=BUET transcript" -F "file=@$T/transcript.pdf;type=application/pdf"); expect "upload a PDF" 201 "$s"
DOC=$(body | j .id)
s=$(upload /documents "$GU" -F kind=TRANSCRIPT -F "file=@$T/transcript.pdf"); expect "same file twice → 400" 400 "$s"
s=$(upload /documents "$GU" -F kind=OTHER -F "file=@$T/fake.pdf;type=application/pdf"); expect "HTML renamed .pdf → 400" 400 "$s"
eq "usage counts it" "1 209715200" "$(get /documents "$GU" | j '.usage.count+" "+o.usage.limitBytes')"
curl -s "$API/documents/$DOC/file" -H "Authorization: Bearer $GU" -o $T/back.pdf
cmp -s $T/transcript.pdf $T/back.pdf && ok "download returns the same bytes" || bad "download" "bytes differ"
s=$(req GET "/documents/$DOC/file" "$AD"); expect "staff can't open a student's file" 403 "$s"

echo "Writing studio"
s=$(req POST /writing/generate "$GU" '{"kind":"EMAIL","professorId":"prof_stevens_han"}'); expect "email template" 200 "$s"
eq "addressed to the professor, template without AI" "template true" "$(body | j '.engine+" "+o.content.startsWith("Dear Professor Han")')"
SOP=$(printf 'Since childhood I had a passion for computers. %.0s' {1..12})
s=$(req POST /writing/drafts "$GU" "{\"kind\":\"SOP\",\"title\":\"Stevens SOP\",\"content\":\"$SOP\",\"programId\":\"prog_stevens_phd\"}"); expect "create draft" 201 "$s"
DR=$(body | j .id)
s=$(req POST "/writing/drafts/$DR/review" "$GU" '{"engine":"rules"}'); expect "instant check" 200 "$s"
ISSUES=$(body | j '.feedback.issues.map(i=>i.text).join("|")')
eq "flags length, clichés and the missing university" "yes yes yes" "$(for r in 'short' 'stock phrases' 'Stevens'; do echo "$ISSUES" | grep -q "$r" && printf yes || printf no; done | sed 's/yes/yes /g; s/ $//')"
s=$(req POST "/writing/drafts/$DR/review" "$GU" '{"engine":"ai"}'); expect "AI review without a key → 403" 403 "$s"
eq "explains why" AI_UNAVAILABLE "$(body | j .code)"
s=$(req GET "/writing/drafts/$DR" "$AD"); expect "drafts are private" 403 "$s"

echo "Recommendations (Pro)"
APPS=$(get /applications "$GU" | j '.columns.flatMap(c=>c.items).map(a=>a.id)')
s=$(req POST /recommendations "$GU" "{\"refereeName\":\"Dr. Farhana Ahmed\",\"refereeEmail\":\"farhana@example.com\",\"applicationIds\":$APPS}"); expect "Starter can't send requests" 403 "$s"
s=$(req PATCH "/admin/users/$GUID/upgrade" "$AD" '{"plan":"PRO","notes":"Smoke test upgrade"}'); expect "admin upgrades to Pro" 200 "$s"
GU=$(login ahmed.rahman@buet.ac.bd)
s=$(req POST /recommendations "$GU" "{\"refereeName\":\"Dr. Farhana Ahmed\",\"refereeEmail\":\"farhana@example.com\",\"applicationIds\":$APPS,\"dueDate\":\"2027-01-10\"}"); expect "request sent" 201 "$s"
LINK=$(body | j .link); TOKEN=${LINK##*/}; RID=$(body | j .id)
[ ${#TOKEN} -ge 30 ] && ok "private link returned once" || bad "link" "$LINK"
s=$(curl -s -o /tmp/hs_body -w '%{http_code}' "$API/public/recommendations/$TOKEN"); expect "referee opens it without an account" 200 "$s"
eq "sees every application" "$(echo $APPS | j .length)" "$(body | j .items.length)"
FIRST=$(echo $APPS | j '[0]')
s=$(curl -s -o /tmp/hs_body -w '%{http_code}' -X POST "$API/public/recommendations/$TOKEN" -H 'Content-Type: application/json' -d "{\"action\":\"confirm\",\"submittedIds\":[\"$FIRST\",\"not-hers\"]}"); expect "referee confirms one" 200 "$s"
eq "only real ids count, in progress" "IN_PROGRESS 1" "$(body | j '.status+" "+o.submittedIds.length')"
eq "student sees it" 1 "$(get /recommendations "$GU" | j '[0].submittedIds.length')"
eq "student notified" "true" "$(get /notifications "$GU" | j '.some(n=>n.kind==="RECOMMENDATION")')"
s=$(req POST "/recommendations/$RID/remind" "$GU"); expect "reminder too soon → 400" 400 "$s"
s=$(curl -s -o /tmp/hs_body -w '%{http_code}' "$API/public/recommendations/not-a-real-token-value-xx"); expect "wrong token → 404" 404 "$s"
s=$(req POST "/recommendations/$RID/cancel" "$GU"); expect "cancel" 200 "$s"
s=$(curl -s -o /tmp/hs_body -w '%{http_code}' "$API/public/recommendations/$TOKEN"); expect "cancelled link stops working" 410 "$s"

echo "Costs and offers"
s=$(req PATCH "/applications/$FIRST" "$GU" '{"status":"ACCEPTED","tuitionPerYear":30000,"tuitionCurrency":"USD","livingCostPerYear":15000,"fundingType":"ASSISTANTSHIP","fundingAmountPerYear":40000,"offerDeadline":"2027-04-15T00:00:00.000Z","feeAmount":75,"feeCurrency":"USD","feeStatus":"PAID"}'); expect "record the offer" 200 "$s"
s=$(req GET /applications/costs "$GU"); expect "costs" 200 "$s"
eq "net cost per year in USD and BDT" "5000 610000" "$(body | j '.offers[0].netPerYear+" "+o.offers[0].netPerYearBdt')"
eq "fee paid counted in taka" 9150 "$(body | j .fees.paidBdt)"

echo "Notifications and journey"
eq "7 kinds, payment always on" "7 true" "$(get /me/notifications "$GU" | j '.kinds.length+" "+o.kinds.find(k=>k.kind==="PAYMENT").email')"
s=$(req PUT /me/notifications "$GU" '{"email":{"APPLICATION_DEADLINE":false,"PAYMENT":false}}'); expect "turn off deadline emails" 200 "$s"
eq "deadline off, payment still on" "false true" "$(body | j '.kinds.find(k=>k.kind==="APPLICATION_DEADLINE").email+" "+o.kinds.find(k=>k.kind==="PAYMENT").email')"
eq "journey: 7 steps, several done" "7 true" "$(get /me/journey "$GU" | j '.steps.length+" "+(o.done>=4)')"

echo "Admin: data sources and duplicates"
s=$(req GET /admin/data-sources "$GU"); expect "students can't see data sources" 403 "$s"
s=$(req GET /admin/data-sources "$AD"); expect "overview" 200 "$s"
eq "5 sources, 4 registers, seed rows counted" "5 4 16" "$(body | j '.sources.length+" "+o.registers.length+" "+o.totals.universities.seed')"
printf 'DLI number,Name of institution\nO19395677305,University of Toronto\n' > $T/dli.csv
s=$(upload /admin/data-sources/register "$AD" -F register=DLI -F "file=@$T/dli.csv;type=text/csv"); expect "upload DLI list" 202 "$s"
sleep 2
eq "run recorded with the unmatched name" "SUCCESS University of Toronto" "$(get '/admin/data-sources/runs?source=register' "$AD" | j '[0].status+" "+o[0].stats.unmatchedNames.join()')"
# A duplicate the way old CSV imports created them.
s=$(req POST /universities "$AD" '{"name":"Temple University","location":"Philadelphia, PA"}'); expect "create a twin of Temple" 201 "$s"
TWIN=$(body | j .id)
eq "duplicates finder pairs them" "Same name" "$(get /admin/data-sources/duplicates "$AD" | j ".find(d=>[d.a.id,d.b.id].includes('$TWIN')).reason")"
s=$(req POST "/admin/data-sources/merge/$TWIN" "$AD" '{"intoId":"univ_temple"}'); expect "merge into the seed row" 200 "$s"
s=$(req GET "/universities/$TWIN" "$AD"); expect "twin is gone" 404 "$s"

rm -rf $T
echo; echo "passed: $PASS  failed: $FAIL"
[ "$FAIL" -eq 0 ]
