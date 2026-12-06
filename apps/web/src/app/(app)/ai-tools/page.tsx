import { redirect } from 'next/navigation';

/** AI tools now live in the SOP & CV studio. */
export default function AiToolsPage() {
  redirect('/writing');
}
