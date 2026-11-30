import { useLocation } from "wouter";
import type { ReactNode } from "react";
import { Navbar } from "./Navbar";
import { SocialNavigation } from "./SocialNavigation";
import "./social-storefront.css";

export function SocialLayout({ children, className = "social-directory" }: {
  children: ReactNode;
  className?: string;
}) {
  const [location] = useLocation();
  return <>
    <Navbar />
    <main className="social-storefront">
      <SocialNavigation />
      <div data-social-route={location} className={`social-route-content ${className}`}>{children}</div>
    </main>
  </>;
}
