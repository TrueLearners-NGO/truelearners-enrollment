import { ScrollText } from 'lucide-react';
import { agreementIntro, agreementSections, agreementTitle } from '../lib/agreementContent';

type Props = { onReadToEnd: () => void };
export function AgreementReader({ onReadToEnd }: Props) {
  return <div className="overflow-hidden rounded-2xl border bg-card">
    <div className="border-b bg-accent/50 p-5"><div className="flex items-center gap-2 text-secondary"><ScrollText className="h-5 w-5"/><p className="font-bold">Please read before choosing courses</p></div><h2 className="mt-2 text-xl font-extrabold">{agreementTitle}</h2><p className="mt-2 text-sm text-muted-foreground">{agreementIntro}</p></div>
    <div className="agreement-reader max-h-[58vh] space-y-5 overflow-y-auto p-5" onScroll={event => { const el = event.currentTarget; if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) onReadToEnd(); }}>
      {agreementSections.map(section => <section key={section.title}><h3 className="text-base font-bold">{section.title}</h3><div className="mt-2 space-y-2 text-sm leading-6 text-muted-foreground">{section.paragraphs.map((text, index) => <p key={index}>{text}</p>)}</div></section>)}
    </div>
    <div className="border-t bg-muted/35 px-5 py-3 text-xs text-muted-foreground">Scroll through the complete guidelines, then confirm that both the learner and guardian agree.</div>
  </div>;
}
