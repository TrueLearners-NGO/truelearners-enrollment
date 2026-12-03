export type ReferralAttribution = {
  referralSource: string;
  referrerHost: string;
  landingPath: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
};

const STORAGE_KEY = 'tl-opportunities-referral';
const clean = (value: string | null | undefined, max = 180) => (value ?? '').trim().slice(0, max);

export function getReferralAttribution(): ReferralAttribution {
  const current = readCurrentAttribution();
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as ReferralAttribution;
      if (parsed.referralSource !== 'Direct' || current.referralSource === 'Direct') return parsed;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch { /* Attribution is optional when browser storage is unavailable. */ }
  return current;
}

function readCurrentAttribution(): ReferralAttribution {
  const params = new URLSearchParams(window.location.search);
  let referrerHost = '';
  try { referrerHost = document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, '') : ''; } catch { /* Ignore malformed referrers. */ }
  const baseSource = referrerHost === 'peachjar.com' || referrerHost.endsWith('.peachjar.com') ? 'Peachjar' : referrerHost === 'truelearners.org' || referrerHost.endsWith('.truelearners.org') ? 'TrueLearners' : referrerHost || 'Direct';
  return {
    referralSource: clean(params.get('utm_source')) || baseSource,
    referrerHost: clean(referrerHost, 255),
    landingPath: clean(window.location.pathname, 300) || '/',
    utmSource: clean(params.get('utm_source')),
    utmMedium: clean(params.get('utm_medium')),
    utmCampaign: clean(params.get('utm_campaign')),
  };
}
