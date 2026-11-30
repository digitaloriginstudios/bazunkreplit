import { Link } from "wouter";
import { Cookie, FileText, Mail, ShieldCheck, Globe2 } from "lucide-react";
import { useSiteSettings, useRawSettings } from "@/context/SiteSettingsContext";
import { parseIconOverrides, iconForPlacement } from "@/design-system/designCenterFields";
import { featureForHref, isFeatureEnabled } from "@/components/FeatureGate";
import { openCookieSettings } from "@/components/CookieConsent";

const API_BASE=(import.meta.env.VITE_API_URL||import.meta.env.VITE_API_BASE_URL||"https://bazunk-api.onrender.com").replace(/\/$/,"");

export function Footer() {
  const s=useSiteSettings();
  const raw=useRawSettings();
  // Footer copy is a published site setting independent of Theme Studio activation.
  const footerAbout=s.footer_about?.trim()||"";
  const studioIcons=parseIconOverrides(raw.icon_overrides);
  const social=[
    {url:s.footer_youtube,Icon:iconForPlacement(studioIcons,"footer_youtube"),label:"YouTube"},
    {url:s.footer_instagram,Icon:iconForPlacement(studioIcons,"footer_instagram"),label:"Instagram"},
    {url:s.footer_twitter,Icon:iconForPlacement(studioIcons,"footer_twitter"),label:"X / Twitter"},
    {url:s.footer_facebook,Icon:iconForPlacement(studioIcons,"footer_facebook"),label:"Facebook"}
  ].filter(item=>item.url&&item.url!=="#");
  return (
    <footer className="bazunk-site-footer bz-compact-footer" aria-label="Bazunk footer">
      <style>{`
        footer.bazunk-site-footer.bz-compact-footer .bz-footer-light-links { background: #fff !important; color: #17365d !important; }
        footer.bazunk-site-footer.bz-compact-footer .bz-footer-light-links a,
        footer.bazunk-site-footer.bz-compact-footer .bz-footer-light-links h2,
        footer.bazunk-site-footer.bz-compact-footer .bz-footer-light-links span { color: #17365d !important; }
        footer.bazunk-site-footer.bz-compact-footer .bz-footer-light-links a:hover { color: #0055a5 !important; text-decoration: underline; }
        footer.bazunk-site-footer.bz-compact-footer .bz-compact-footer-inner .bz-compact-footer-links a,
        footer.bazunk-site-footer.bz-compact-footer .bz-compact-footer-inner .bz-compact-footer-links a span,
        footer.bazunk-site-footer.bz-compact-footer .bz-compact-footer-inner .bz-compact-footer-social a { color: #fff !important; }
        footer.bazunk-site-footer.bz-compact-footer .bz-compact-footer-inner .bz-compact-footer-about,
        footer.bazunk-site-footer.bz-compact-footer .bz-compact-footer-inner .bz-compact-footer-bottom p,
        footer.bazunk-site-footer.bz-compact-footer .bz-compact-footer-inner .bz-compact-footer-bottom button { color: #e2e8f0 !important; }
        footer.bazunk-site-footer.bz-compact-footer a:focus-visible,
        footer.bazunk-site-footer.bz-compact-footer button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
      `}</style>
      <div className="bz-compact-footer-inner">
        <div className="bz-compact-footer-main">
          <Link href="/" className="bz-compact-footer-brand" aria-label="Bazunk home">
            <img src={s.site_logo_url?.startsWith("/api/site-media/")?API_BASE+s.site_logo_url:"/bazunk-brand-dark.png"} alt={s.site_name||"Bazunk"} data-theme-edit="site_logo_url"/>
          </Link>
          <nav className="bz-compact-footer-links" aria-label="Footer links">
            <Link href="/privacy"><ShieldCheck size={20}/> <span>Privacy</span></Link>
            <Link href="/terms"><FileText size={20}/> <span>Terms</span></Link>
            <Link href="/legal/social-copyright"><FileText size={20}/> <span>Copyright reports</span></Link>
            <Link href="/cookies"><Cookie size={20}/> <span>Cookies</span></Link>
            <Link href="/support"><Mail size={20}/> <span>Contact</span></Link>
            <Link href="/our-sites"><Globe2 size={20}/> <span>Our Sites</span></Link>
          </nav>
          <div className="bz-compact-footer-social" aria-label="Bazunk social media">
            {social.map(({url,Icon,label})=><a key={label} href={url} target="_blank" rel="noopener noreferrer" aria-label={label}><Icon size={19}/></a>)}
          </div>
        </div>
        {footerAbout&&<p className="bz-compact-footer-about" data-theme-edit="footer_about">{footerAbout}</p>}
        <div className="bz-compact-footer-bottom">
          <p>&copy; {new Date().getFullYear()} {s.footer_copyright||"Bazunk Marketplace USA LLC."} All rights reserved.</p>
          <button type="button" onClick={openCookieSettings}>Cookie Settings</button>
        </div>
        <div className="bz-compact-footer-wave" aria-hidden="true"><span/></div>
      </div>
    <div className="bz-footer-light-links py-3 px-4 flex flex-wrap justify-center items-center gap-y-2 text-center"><a href="/affiliates" className="underline">Affiliate Programme</a><span className="mx-2">·</span><a href="/affiliates/apply" className="underline">Apply to become an affiliate</a><span className="mx-2">·</span><a href="/affiliates/login" className="underline">Affiliate login</a></div><nav aria-label="Discover and save" className="bz-footer-light-links mx-auto max-w-7xl px-4 py-5"><h2 className="font-bold">Discover &amp; Save</h2><div className="mt-2 flex flex-wrap gap-3">{[["deals","Deals"],["under-5","Under £5"],["under-10","Under £10"],["99p-auctions","99p auctions"],["christmas","Christmas"],["trending","Trending"],["new-arrivals","New arrivals"],["price-drops","Price drops"],["ending-soon","Ending soon"],["free-delivery","Free delivery"],["gift-finder","Gift finder"],["local","Local marketplace"]].filter(([slug])=>{const feature=featureForHref("/"+slug);return !feature||isFeatureEnabled(raw,feature);}).map(([slug,label])=><a key={slug} href={"/"+slug} className="underline">{label}</a>)}</div></nav></footer>
  );
}
