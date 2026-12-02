const LOGO_URL = 'https://images.fillout.com/orgid-920512/flowpublicid-account/widgetid-branding-kit-logo/wE6QJUzte8wxyAstA3cpBY/logo-primary.png';

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <img src={LOGO_URL} alt="TrueLearners" className={compact ? 'h-8 w-auto object-contain' : 'h-10 w-auto object-contain'} />
      <span className="h-7 w-px bg-border" aria-hidden="true" />
      <span className="font-semibold tracking-tight text-secondary">Opportunities</span>
    </span>
  );
}
