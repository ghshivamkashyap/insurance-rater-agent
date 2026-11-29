import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { HealthIndicator } from "@/components/health-indicator";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Insurance Rater Agent",
  description:
    "Reads a motor policy PDF and finds the OD and TP brokerage rate in the insurer's grid, citing every step.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafb" },
    { media: "(prefers-color-scheme: dark)", color: "#16161a" },
  ],
};

function LogoMark() {
  return (
    <span
      aria-hidden
      className="relative grid size-7 place-items-center rounded-lg bg-gradient-to-br from-brand to-[color-mix(in_oklch,var(--brand),black_25%)] text-brand-foreground shadow-xs ring-1 ring-black/5 ring-inset"
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none">
        <path
          d="M12 3 5 6v5.5c0 4.2 2.9 8 7 9.5 4.1-1.5 7-5.3 7-9.5V6l-7-3Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="m9 12 2.2 2.2L15.5 10"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <TooltipProvider delay={250}>
          {/* Soft brand glow behind the top of every page. */}
          <div
            aria-hidden
            className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-80 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklch,var(--brand)_9%,transparent),transparent)]"
          />
          <header className="sticky top-0 z-40 border-b bg-background/75 backdrop-blur-xl supports-[backdrop-filter]:bg-background/65">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
              <div className="flex items-center gap-6">
                <Link
                  href="/"
                  className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <LogoMark />
                  <span className="text-[0.9375rem] font-semibold tracking-tight">
                    Rater Agent
                  </span>
                </Link>
                <nav className="hidden items-center gap-1 text-sm md:flex">
                  <Link
                    href="/"
                    className="rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    Analyse
                  </Link>
                  <Link
                    href="/#history"
                    className="rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    History
                  </Link>
                </nav>
              </div>
              <div className="flex items-center gap-3">
                <span className="hidden text-xs text-muted-foreground lg:inline">
                  Motor policy → OD / TP brokerage, with citations
                </span>
                <HealthIndicator />
              </div>
            </div>
          </header>
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
            {children}
          </main>
          <footer className="border-t">
            <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <span>
                The AI only reads the policy. Every rate is looked up
                deterministically in the insurer&apos;s grid.
              </span>
              <span>Uploads and results are stored in MongoDB Atlas.</span>
            </div>
          </footer>
        </TooltipProvider>
      </body>
    </html>
  );
}
