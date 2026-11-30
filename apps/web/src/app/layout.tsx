import type { Metadata } from "next";
import Script from "next/script";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { Toaster } from "sonner";
import TRPCProvider from "@/app/_trpc/provider";
import { CookieConsent } from "@/components/cookie-consent";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { SmoothScrollProvider } from "@/components/SmoothScrollProvider";
import { ThemeProvider } from "@/components/theme-provider";
import { defaultLocale, type Locale } from "@/i18n/config";
import enMessages from "@/messages/en";
import hiMessages from "@/messages/hi";
import {
	constructMetadata,
	generateOrganizationSchema,
	generateSoftwareApplicationSchema,
	generateWebSiteSchema,
} from "@/lib/seo";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const notoDevanagari = Noto_Sans_Devanagari({
	subsets: ["devanagari"],
	variable: "--font-devanagari",
	weight: ["400", "500", "600", "700"],
	display: "swap",
});

const fallbackMessages: Record<Locale, any> = {
	en: enMessages,
	hi: hiMessages,
};

const baseSeo = constructMetadata({
	title: "Evaluna ERP — Enterprise Resource Planning & POS Billing System",
	description:
		"Next-generation Enterprise Resource Planning and field operations platform built for retail chains, FMCG distribution, and warehouse logistics.",
	canonicalPath: "/",
});

export const metadata: Metadata = {
	...baseSeo,
	manifest: "/manifest.json",
	icons: {
		icon: "/logo.png",
		shortcut: "/logo.png",
		apple: "/logo.png",
	},
	appleWebApp: {
		capable: true,
		statusBarStyle: "black-translucent",
		title: "Evaluna ERP",
	},
};

export default async function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	let locale: Locale = defaultLocale;
	let messages: any = enMessages;

	try {
		const resolvedLocale = await getLocale();
		if (resolvedLocale === "hi" || resolvedLocale === "en") {
			locale = resolvedLocale as Locale;
		}
		messages = await getMessages();
	} catch {
		messages = fallbackMessages[locale] || enMessages;
	}

	if (!messages || Object.keys(messages).length === 0) {
		messages = fallbackMessages[locale] || enMessages;
	}

	const orgSchema = generateOrganizationSchema();
	const webSiteSchema = generateWebSiteSchema();
	const appSchema = generateSoftwareApplicationSchema();

	return (
		<html lang={locale} suppressHydrationWarning>
			<head suppressHydrationWarning>
				<link rel="manifest" href="/manifest.json" />
				<link rel="icon" type="image/png" href="/logo.png" />
				<link rel="shortcut icon" href="/logo.png" />
				<link rel="apple-touch-icon" href="/logo.png" />
				<meta name="theme-color" content="#0f172a" />
				<meta name="apple-mobile-web-app-capable" content="yes" />
				<meta
					name="apple-mobile-web-app-status-bar-style"
					content="black-translucent"
				/>
				<meta name="apple-mobile-web-app-title" content="Evaluna ERP" />
				<script
					type="application/ld+json"
					dangerouslySetInnerHTML={{ __html: JSON.stringify(orgSchema) }}
				/>
				<script
					type="application/ld+json"
					dangerouslySetInnerHTML={{ __html: JSON.stringify(webSiteSchema) }}
				/>
				<script
					type="application/ld+json"
					dangerouslySetInnerHTML={{ __html: JSON.stringify(appSchema) }}
				/>
			</head>
			<body
				className={`${inter.className} ${notoDevanagari.variable} ${inter.variable}`}
				suppressHydrationWarning
			>
				<Script
					id="ignore-extension-crashes"
					strategy="beforeInteractive"
					dangerouslySetInnerHTML={{
						__html: `(function(){
							if(typeof window!=='undefined'){
								window.addEventListener('error',function(e){
									if(e.filename&&e.filename.startsWith('chrome-extension://')){
										e.stopImmediatePropagation();
										e.preventDefault();
										return true;
									}
								},true);
								window.addEventListener('unhandledrejection',function(e){
									var reason=e.reason&&e.reason.stack?e.reason.stack:'';
									if(reason.indexOf('chrome-extension://')!==-1){
										e.stopImmediatePropagation();
										e.preventDefault();
										return true;
									}
								},true);
								if(typeof MutationObserver!=='undefined'){
									new MutationObserver(function(mutations){
										mutations.forEach(function(m){
											if(m.type==='attributes'&&m.attributeName==='bis_skin_checked'){
												m.target.removeAttribute('bis_skin_checked');
											}
										});
									}).observe(document.documentElement,{attributes:true,subtree:true,attributeFilter:['bis_skin_checked']});
								}
							}
						})();`,
					}}
				/>
				<NextIntlClientProvider locale={locale} messages={messages}>
					<ThemeProvider
						attribute="class"
						defaultTheme="system"
						enableSystem
						disableTransitionOnChange
					>
						<TRPCProvider>
							<SmoothScrollProvider>
								<main suppressHydrationWarning>{children}</main>
								<Toaster richColors position="top-right" />
								<CookieConsent />
								<ServiceWorkerRegister />
							</SmoothScrollProvider>
						</TRPCProvider>
					</ThemeProvider>
				</NextIntlClientProvider>
			</body>
		</html>
	);
}
