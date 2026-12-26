import { GeistSans } from "geist/font/sans";

/** Block previews use the neutral shadcn theme and Geist, not the site's brand (app/brand.css). */
export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-neutral className={GeistSans.variable}>
      {/* On body, so menus and tooltips that open outside this element match too. */}
      <style>{`body{font-family:${GeistSans.style.fontFamily},ui-sans-serif,system-ui,sans-serif}`}</style>
      {children}
    </div>
  );
}
