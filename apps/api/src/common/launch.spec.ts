import { sniffFile, safeFileName } from '../modules/documents/documents.module';
import { fxRates, toBdt } from './fx';
import { emailAllowed } from './notify/notify.service';

describe('document vault file checks', () => {
  it('recognises formats by their bytes, not the name', () => {
    expect(sniffFile(Buffer.from('%PDF-1.7\n...'), 'a.pdf')?.mime).toBe('application/pdf');
    expect(sniffFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'x')?.ext).toBe('png');
    expect(sniffFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'scan.jpeg')?.ext).toBe('jpg');
    expect(sniffFile(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'cv.docx')?.ext).toBe('docx');
    expect(sniffFile(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'archive.zip')).toBeNull();
    expect(sniffFile(Buffer.from('<html><script>'), 'evil.pdf')).toBeNull();
  });
  it('makes download names safe', () => {
    expect(safeFileName('my "transcript"\r\n.pdf')).toBe('my _transcript_.pdf');
  });
});

describe('fx', () => {
  const before = process.env.FX_RATES_BDT;
  afterEach(() => (process.env.FX_RATES_BDT = before));
  it('converts with defaults and overrides', () => {
    expect(toBdt(100, 'USD')).toBe(12200);
    process.env.FX_RATES_BDT = '{"USD":120}';
    expect(toBdt(100, 'usd')).toBe(12000);
    expect(fxRates().GBP).toBe(155);
    expect(toBdt(100, 'XYZ')).toBeNull();
    process.env.FX_RATES_BDT = 'not json';
    expect(toBdt(1, 'USD')).toBe(122);
  });
});

describe('notification preferences', () => {
  it('sends optional emails unless turned off, and always sends payment emails', () => {
    expect(emailAllowed({}, 'APPLICATION_DEADLINE')).toBe(true);
    expect(emailAllowed({ email: { APPLICATION_DEADLINE: false } }, 'APPLICATION_DEADLINE')).toBe(false);
    expect(emailAllowed({ email: { PAYMENT: false } }, 'PAYMENT')).toBe(true);
    expect(emailAllowed(null, 'OUTREACH_FOLLOWUP')).toBe(true);
  });
});
