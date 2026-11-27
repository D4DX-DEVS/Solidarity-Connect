import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Globe,
  Check,
  ChevronRight,
  Loader2,
  LockKeyhole,
  Mail,
  MapPin,
  Phone,
  ChevronsUpDown,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import {
  getCountries,
  getCountryCallingCode,
  isValidPhoneNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/mobile"; // mobile-only metadata: sign-in numbers are mobiles
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import PoweredBy, { PoweredByLine, SOLIDARITY_SITE_URL } from "@/components/shared/PoweredBy";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth, type LoginAccount } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { getRoleDisplay } from "@/lib/adminKinds";
import { getHomeRouteByRole } from "@/lib/roleRoutes";
import { cn } from "@/lib/utils";
import { loginAPI } from "@/utils/api";
import { dobToIso, formatDobInput } from "@/lib/dob";

/**
 * Phone-first sign-in, mobile-first layout.
 *
 *   mobile number + date of birth → pick an account
 *
 * The date of birth on the member record unlocks the whole number; every account
 * on it (member, admin roles) is listed to enter.
 */
type Step = "phone" | "accounts";

/** The shared QA number signs in with 00/00/0000 (loginService TEST_DOB). */
const TEST_PHONE = "9876543210";
const TEST_DOB_LABEL = "00/00/0000";
const TEST_DOB = "0000-00-00";

const serif = { fontFamily: '"Fraunces", Georgia, serif' } as const;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "Something went wrong. Please try again.";
}

const STEP_ORDER: Step[] = ["phone", "accounts"];

const FLOW = [
  { title: "Number and date of birth", sub: "As on your member profile" },
  { title: "Pick your account", sub: "Every role, one login" },
];



/** Corridors we serve most; pinned above the full list so nobody scrolls for them. */
const PINNED: CountryCode[] = ["IN", "AE", "SA", "QA", "KW", "OM", "BH", "MY", "SG", "GB", "US", "AU"];

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null; // ponytail: ancient browser — country code alone still reads fine
  }
})();

const nameOf = (code: CountryCode) => regionNames?.of(code) ?? code;

/** cmdk matches on `value`, so pack name + ISO code + dial into it. */
const entry = (code: CountryCode) => ({
  code,
  name: nameOf(code),
  dial: getCountryCallingCode(code),
  search: `${nameOf(code)} ${code} +${getCountryCallingCode(code)}`,
});

const PINNED_COUNTRIES = PINNED.map(entry);
const OTHER_COUNTRIES = getCountries()
  .filter((code) => !PINNED.includes(code))
  .map(entry)
  .sort((a, b) => a.name.localeCompare(b.name));

const Login = () => {
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState<CountryCode>("IN"); // ponytail: IN default; locale sniffing guessed wrong on mobile
  const [dob, setDob] = useState("");
  const [accounts, setAccounts] = useState<LoginAccount[]>([]);
  const [ticket, setTicket] = useState("");
  const [loading, setLoading] = useState(false);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [countryOpen, setCountryOpen] = useState(false);

  const navigate = useNavigate();
  const { login, isAuthenticated, userRole } = useAuth();
  const { toast } = useToast();

  // PWA cold start opens start_url "/" → /login even with a valid stored
  // session; send signed-in users straight to their home instead.
  useEffect(() => {
    if (isAuthenticated) navigate(getHomeRouteByRole(userRole), { replace: true });
  }, [isAuthenticated, userRole, navigate]);

  const dial = getCountryCallingCode(country);
  const phoneIsValid = isValidPhoneNumber(phone, country);
  const fullPhone = `${dial}${phone}`;
  const isTestPhone = country === "IN" && phone === TEST_PHONE;
  const dobIso = isTestPhone && dob === TEST_DOB_LABEL ? TEST_DOB : dobToIso(dob);
  const dobComplete = dob.length === 10;
  const stepIndex = STEP_ORDER.indexOf(step);

  const failWith = useCallback(
    (error: unknown) => {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    },
    [toast]
  );

  /** Enter a specific account: swap the ticket for a real session and route in. */
  const enterAccount = useCallback(
    async (account: LoginAccount, ticketValue: string) => {
      setEnteringId(account.id);
      try {
        const result = await loginAPI.selectAccount(ticketValue, account.id, account.type);
        const { token, user, member, userType } = result.data;
        const profile = account.type === "member" ? member : user;

        login(token, profile, userType);
        navigate(account.type === "member" ? "/member-dashboard" : getHomeRouteByRole(profile?.role));
      } catch (error) {
        failWith(error);
        setEnteringId(null);
      }
    },
    [failWith, login, navigate]
  );

  const signIn = async () => {
    if (!phoneIsValid || !dobIso || loading) return;

    setLoading(true);
    try {
      const result = await loginAPI.verifyDob(fullPhone, dobIso);
      const found = (result.data?.accounts || []) as LoginAccount[];
      const issuedTicket: string = result.data?.ticket;

      setAccounts(found);
      setTicket(issuedTicket);

      // Nothing to choose between — go straight in.
      if (found.length === 1) {
        await enterAccount(found[0], issuedTicket);
        return;
      }
      setStep("accounts");
    } catch (error) {
      failWith(error);
    } finally {
      setLoading(false);
    }
  };

  const submitOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void signIn();
    }
  };

  const resetToPhone = () => {
    setStep("phone");
    setAccounts([]);
    setTicket("");
  };

  const heading = useMemo(() => {
    if (step === "phone") return { title: "Sign in", sub: "Use your mobile number and date of birth." };
    return { title: "Choose an account", sub: "This number holds more than one role." };
  }, [step]);

  return (
    <div className="min-h-[100dvh] bg-[#f6f2ec] text-stone-900 lg:grid lg:grid-cols-[47%_1fr] xl:grid-cols-[44%_1fr]">
      {/* ————— Brand panel — desktop only ————— */}
      <aside className="relative hidden overflow-hidden bg-[#191013] lg:flex lg:flex-col lg:justify-between lg:p-10 xl:p-14">
        {/* Atmosphere: red ember glow + fine grid */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-32 top-1/3 h-[30rem] w-[30rem] rounded-full bg-[#e23636]/[0.16] blur-[120px]" />
          <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#e23636]/[0.09] blur-[90px]" />
          <div
            className="absolute inset-0 opacity-[0.35]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)",
              backgroundSize: "44px 44px",
            }}
          />
        </div>

        <div className="relative z-10 flex items-center gap-4">
          <img src="/logo.jpg" alt="" className="h-14 w-14 rounded-2xl object-contain ring-1 ring-white/10" />
          <div>
            <span className="block text-lg font-bold tracking-[0.18em] text-white">SOLIDARITY</span>
            <span className="block text-[11px] font-medium uppercase tracking-[0.28em] text-stone-400">
              Organization Portal
            </span>
          </div>
        </div>

        <div className="relative z-10">
          <h1
            className="text-[3.4rem] font-semibold leading-[1.04] tracking-tight text-white xl:text-[4rem]"
            style={serif}
          >
            One number.
            <br />
            <span className="text-[#f0574f]">Every role.</span>
          </h1>

          {/* Live flow rail — highlights the step the user is on */}
          <ol className="mt-10 space-y-0">
            {FLOW.map((item, i) => {
              const active = i === stepIndex;
              const done = i < stepIndex;
              return (
                <li key={item.title} className="relative flex gap-4 pb-7 last:pb-0">
                  {i < FLOW.length - 1 && (
                    <span
                      className={cn(
                        "absolute left-[15px] top-8 h-[calc(100%-1.75rem)] w-px",
                        done ? "bg-[#f0574f]/60" : "bg-white/10"
                      )}
                    />
                  )}
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold transition-colors duration-300",
                      active
                        ? "border-[#f0574f] bg-[#f0574f] text-white shadow-[0_0_24px_rgba(240,87,79,0.45)]"
                        : done
                          ? "border-[#f0574f]/60 bg-transparent text-[#f0574f]"
                          : "border-white/15 text-stone-500"
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className="pt-1">
                    <span
                      className={cn(
                        "block text-[15px] font-semibold transition-colors duration-300",
                        active ? "text-white" : done ? "text-stone-300" : "text-stone-500"
                      )}
                    >
                      {item.title}
                    </span>
                    <span className="mt-0.5 block text-[12.5px] text-stone-500">{item.sub}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="relative z-10 space-y-3">
          <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-5 py-4 backdrop-blur">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#f0574f]" />
            <p className="text-[13px] leading-relaxed text-stone-400">
              Your date of birth must match your member profile. Too many wrong tries lock the number for a while.
            </p>
          </div>
          <ContactDetails tone="dark" />
          <div className="flex items-center justify-between gap-3">
            <a
              href={SOLIDARITY_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-2 rounded-xl px-1 py-1 text-[13px] font-semibold text-stone-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f0574f]/40"
            >
              <Globe className="h-4 w-4 text-[#f0574f]" />
              solidarityym.org
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </a>
            <PoweredBy tone="dark" className="w-auto" />
          </div>
        </div>
      </aside>

      {/* ————— Form panel ————— */}
      <main className="flex min-h-[100dvh] flex-col items-center justify-center lg:min-h-0">
        <div className="mx-auto flex w-full max-w-[30rem] flex-1 flex-col justify-center px-5 py-6 sm:py-10 lg:flex-none lg:px-8">
          {/* Card on tablet+; bare, edge-to-edge form on phones */}
          <div className="flex flex-col sm:flex-none sm:rounded-[1.75rem] sm:border sm:border-stone-200/80 sm:bg-white sm:p-9 sm:shadow-[0_24px_60px_-24px_rgba(28,18,16,0.18)] lg:p-10">
            {/* Brand row — hidden once the desktop panel shows it */}
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <img
                src="/logo.jpg"
                alt=""
                className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain ring-1 ring-stone-200"
              />
              <div className="min-w-0">
                <span className="block truncate text-[15px] font-bold tracking-[0.14em] text-stone-900">
                  SOLIDARITY
                </span>
                <span className="block truncate text-[10px] font-medium uppercase tracking-[0.24em] text-stone-400">
                  Organization Portal
                </span>
              </div>
              <span className="ml-auto shrink-0 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-[11px] font-semibold text-stone-500">
                {stepIndex + 1} / {FLOW.length}
              </span>
            </div>

            {step !== "phone" && (
              <button
                type="button"
                onClick={resetToPhone}
                disabled={Boolean(enteringId)}
                className="-ml-2 mb-4 inline-flex w-fit items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-stone-500 transition-colors hover:text-stone-900 disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" />
                Start over
              </button>
            )}

            <header className="mb-7 text-center sm:text-left">
              <h2 className="text-[2rem] font-semibold tracking-tight text-stone-900 sm:text-[2.15rem]" style={serif}>
                {heading.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-stone-500">{heading.sub}</p>
            </header>

            {/* key={step} restarts the entrance animation on every step change */}
            <div key={step} className="animate-in fade-in slide-in-from-bottom-3 duration-300">
              {step === "phone" && (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <label htmlFor="login-phone" className="text-[13px] font-semibold text-stone-600">
                      Mobile number
                    </label>
                    <div className="relative">
                      <div className="absolute left-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 text-sm text-stone-600">
                        <Smartphone className="pointer-events-none h-4 w-4 shrink-0 text-stone-400" />
                        <Popover open={countryOpen} onOpenChange={setCountryOpen}>
                          <PopoverTrigger
                            aria-label="Country code"
                            className="flex h-8 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-stone-700 transition-colors hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            {country} +{dial}
                            <ChevronsUpDown className="h-3.5 w-3.5 text-stone-400" />
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-[17rem] p-0">
                            <Command>
                              <CommandInput placeholder="Search country or code…" />
                              <CommandList>
                                <CommandEmpty>No country found.</CommandEmpty>
                                {[
                                  { heading: "Frequent", items: PINNED_COUNTRIES },
                                  { heading: "All countries", items: OTHER_COUNTRIES },
                                ].map((group) => (
                                  <CommandGroup key={group.heading} heading={group.heading}>
                                    {group.items.map((c) => (
                                      <CommandItem
                                        key={c.code}
                                        value={c.search}
                                        onSelect={() => {
                                          setCountry(c.code);
                                          setPhone("");
                                          setCountryOpen(false);
                                        }}
                                      >
                                        <Check
                                          className={cn(
                                            "mr-2 h-4 w-4 shrink-0",
                                            c.code === country ? "opacity-100" : "opacity-0"
                                          )}
                                        />
                                        <span className="truncate">{c.name}</span>
                                        <span className="ml-auto pl-2 text-stone-400">+{c.dial}</span>
                                      </CommandItem>
                                    ))}
                                  </CommandGroup>
                                ))}
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                        <div className="pointer-events-none h-5 w-px bg-stone-200" />
                      </div>
                      <Input
                        id="login-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        autoFocus
                        placeholder="Mobile number"
                        value={phone}
                        onChange={(e) => {
                          const raw = e.target.value;
                          // A pasted +country number picks its own country.
                          if (raw.trim().startsWith("+")) {
                            const parsed = parsePhoneNumberFromString(raw.trim());
                            if (parsed?.country) {
                              setCountry(parsed.country);
                              setPhone(parsed.nationalNumber);
                              return;
                            }
                          }
                          setPhone(raw.replace(/\D/g, "").slice(0, 15));
                        }}
                        onKeyDown={submitOnEnter}
                        maxLength={15}
                        className="h-14 rounded-2xl border-stone-200 bg-white pl-[7.75rem] text-base font-medium tracking-wide shadow-sm transition-shadow focus-visible:border-primary/50 focus-visible:ring-4 focus-visible:ring-primary/10"
                      />
                    </div>
                    {phone.length > 0 && !phoneIsValid && (
                      <p className="text-xs font-medium text-destructive">
                        Enter a valid mobile number for {regionNames?.of(country) ?? country}.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="login-dob" className="text-[13px] font-semibold text-stone-600">
                      Date of birth
                    </label>
                    <div className="relative">
                      <CalendarDays className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                      <Input
                        id="login-dob"
                        type="text"
                        inputMode="numeric"
                        autoComplete="bday"
                        placeholder="DD/MM/YYYY"
                        value={dob}
                        onChange={(e) => setDob(formatDobInput(e.target.value))}
                        onKeyDown={submitOnEnter}
                        maxLength={10}
                        aria-invalid={dobComplete && !dobIso}
                        aria-describedby="login-dob-hint"
                        className="h-14 rounded-2xl border-stone-200 bg-white pl-11 text-base font-medium tracking-wide shadow-sm transition-shadow focus-visible:border-primary/50 focus-visible:ring-4 focus-visible:ring-primary/10"
                      />
                    </div>
                    {dobComplete && !dobIso ? (
                      <p id="login-dob-hint" className="text-xs font-medium text-destructive">Enter a real date as DD/MM/YYYY.</p>
                    ) : (
                      <p id="login-dob-hint" className="text-xs text-stone-500">Day, month and year, as on your member profile.</p>
                    )}
                  </div>

                  {isTestPhone && (
                    <p className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
                      Test number — date of birth <span className="font-bold">{TEST_DOB_LABEL}</span>.
                    </p>
                  )}

                  <Button
                    onClick={() => void signIn()}
                    disabled={!phoneIsValid || !dobIso || loading}
                    className="h-14 w-full rounded-2xl text-base font-semibold shadow-[0_10px_24px_-10px_rgba(226,54,54,0.55)] transition-all hover:shadow-[0_14px_30px_-10px_rgba(226,54,54,0.6)] active:scale-[0.99] disabled:shadow-none"
                  >
                    {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    {loading ? "Signing in…" : "Sign in"}
                    {!loading && <ArrowRight className="ml-2 h-4 w-4" />}
                  </Button>
                </div>
              )}

              {step === "accounts" && (
                <div className="space-y-3">
                  {accounts.map((account) => {
                    const { icon: Icon } = getRoleDisplay(account.role, account.adminKind);
                    const isEntering = enteringId === account.id;
                    const isBusy = Boolean(enteringId);

                    return (
                      <button
                        key={account.id}
                        type="button"
                        onClick={() => void enterAccount(account, ticket)}
                        disabled={isBusy}
                        className={cn(
                          "group flex w-full items-center gap-4 rounded-2xl border border-stone-200 bg-white px-4 py-4 text-left shadow-sm transition-all",
                          "hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md active:scale-[0.99]",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2",
                          isBusy && !isEntering && "opacity-50"
                        )}
                      >
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <Icon className="h-5 w-5" />
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-stone-900">
                            {account.label}
                          </span>
                          <span className="mt-0.5 block truncate text-[13px] text-stone-500">
                            {account.scope || account.name}
                          </span>
                        </span>

                        {isEntering ? (
                          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
                        ) : (
                          <ChevronRight className="h-5 w-5 shrink-0 text-stone-300 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-8 lg:hidden">
              <div className="flex items-center justify-center gap-2 text-[11px] text-stone-400">
                <LockKeyhole className="h-3 w-3" />
                <span>Secure sign-in · wrong tries lock the number</span>
              </div>
              <ContactDetails tone="light" className="mt-6" />
            </div>

            {/* Static page (public/about), so a plain link rather than the SPA router */}
            <p className="flex items-center justify-center gap-3 pt-6 text-center text-xs text-stone-400">
              <a href="/about/" className="underline-offset-4 hover:text-stone-600 hover:underline">
                About Solidarity Connect
              </a>
              <span aria-hidden className="h-3 w-px bg-stone-300" />
              <a
                href={SOLIDARITY_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-stone-500 underline-offset-4 hover:text-primary hover:underline"
              >
                <Globe className="h-3 w-3" />
                solidarityym.org
              </a>
            </p>
          </div>
        </div>

        {/* Credit pinned to the bottom of the screen on mobile; desktop shows it in the brand panel */}
        <div className="flex justify-center pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
          <PoweredByLine />
        </div>
      </main>
    </div>
  );
};

const CONTACT = {
  address: "Solidarity Youth Movement, P.B# 833, Hira centre, Mavoor road, Kozhikode, Kerala",
  email: "solidarityym@gmail.com",
  phone: "+91 9847283651",
} as const;

/** Organisation address, email and phone, as listed on solidarityym.org. */
function ContactDetails({ tone, className }: { tone: "dark" | "light"; className?: string }) {
  const dark = tone === "dark";
  const text = dark ? "text-stone-400" : "text-stone-500";
  const link = dark ? "hover:text-white" : "hover:text-primary";
  const icon = cn("mt-0.5 h-3.5 w-3.5 shrink-0", dark ? "text-[#f0574f]" : "text-stone-400");
  return (
    <address className={cn("space-y-1.5 px-1 text-[12.5px] not-italic leading-relaxed", text, className)}>
      <p className="flex items-start gap-2">
        <MapPin className={icon} />
        <span>{CONTACT.address}</span>
      </p>
      <p className="flex flex-wrap gap-x-5 gap-y-1.5">
        <a href={`mailto:${CONTACT.email}`} className={cn("inline-flex items-start gap-2 transition-colors", link)}>
          <Mail className={icon} />
          {CONTACT.email}
        </a>
        <a href={`tel:${CONTACT.phone.replace(/\s/g, "")}`} className={cn("inline-flex items-start gap-2 transition-colors", link)}>
          <Phone className={icon} />
          {CONTACT.phone}
        </a>
      </p>
    </address>
  );
}

export default Login;
