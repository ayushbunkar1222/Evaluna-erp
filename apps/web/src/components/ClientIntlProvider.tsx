"use client";

import { NextIntlClientProvider } from "next-intl";
import { useEffect, useState } from "react";
import { defaultLocale, type Locale } from "@/i18n/config";
import enMessages from "@/messages/en";
import hiMessages from "@/messages/hi";

const ALL_MESSAGES: Record<Locale, any> = {
	en: enMessages,
	hi: hiMessages,
};

function readLocaleCookie(): Locale {
	if (typeof document === "undefined") return defaultLocale;
	const match = document.cookie.match(/(?:^|;\s*)(?:locale|NEXT_LOCALE)=([^;]+)/);
	const val = match?.[1]?.trim();
	return val === "hi" ? "hi" : defaultLocale;
}

export function ClientIntlProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	const [locale, setLocale] = useState<Locale>(defaultLocale);

	useEffect(() => {
		const saved = readLocaleCookie();
		if (saved !== locale) {
			setLocale(saved);
			document.documentElement.lang = saved;
		}
	}, []);

	return (
		<NextIntlClientProvider
			locale={locale}
			messages={ALL_MESSAGES[locale] || enMessages}
			timeZone="Asia/Kolkata"
		>
			{children}
		</NextIntlClientProvider>
	);
}
