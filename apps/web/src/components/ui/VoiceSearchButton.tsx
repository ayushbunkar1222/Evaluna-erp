"use client";

import { Button } from "@evaluna/ui/components/button";
import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

interface VoiceSearchButtonProps {
	onTranscript: (text: string) => void;
	locale?: string;
	className?: string;
	title?: string;
}

export function VoiceSearchButton({
	onTranscript,
	locale = "en",
	className = "h-9 w-9 sm:h-10 sm:w-10 shrink-0 p-0",
	title,
}: VoiceSearchButtonProps) {
	const [isListening, setIsListening] = useState(false);
	const recognitionRef = useRef<any>(null);

	useEffect(() => {
		return () => {
			try {
				recognitionRef.current?.stop();
			} catch {
				// ignore
			}
		};
	}, []);

	const toggleListening = () => {
		if (typeof window === "undefined") return;

		if (isListening) {
			try {
				recognitionRef.current?.stop();
			} catch {
				// ignore
			}
			setIsListening(false);
			return;
		}

		const SpeechRecognitionCtor =
			(window as any).SpeechRecognition ||
			(window as any).webkitSpeechRecognition;

		if (!SpeechRecognitionCtor) {
			toast.error(
				locale === "hi"
					? "इस ब्राउज़र में वॉइस सर्च उपलब्ध नहीं है"
					: "Voice search is not supported in this browser",
			);
			return;
		}

		try {
			const recognition = new SpeechRecognitionCtor();
			recognition.lang = locale === "hi" ? "hi-IN" : "en-IN";
			recognition.interimResults = false;
			recognition.maxAlternatives = 1;

			recognition.onstart = () => {
				setIsListening(true);
				toast.info(
					locale === "hi" ? "बोलें... (सुन रहा है)" : "Listening... speak item name",
				);
			};

			recognition.onresult = (event: any) => {
				const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
				if (transcript) {
					onTranscript(transcript);
					toast.success(
						locale === "hi" ? `खोजा गया: "${transcript}"` : `Heard: "${transcript}"`,
					);
				}
			};

			recognition.onerror = (event: any) => {
				setIsListening(false);
				if (event?.error !== "aborted" && event?.error !== "no-speech") {
					toast.error(
						locale === "hi"
							? "माइक एक्सेस या आवाज़ पहचानने में समस्या हुई"
							: "Could not capture voice input",
					);
				}
			};

			recognition.onend = () => {
				setIsListening(false);
			};

			recognitionRef.current = recognition;
			recognition.start();
		} catch {
			setIsListening(false);
			toast.error(
				locale === "hi"
					? "वॉइस सर्च शुरू नहीं हो सका"
					: "Failed to start voice search",
			);
		}
	};

	return (
		<Button
			type="button"
			variant={isListening ? "destructive" : "outline"}
			size="icon"
			onClick={toggleListening}
			className={`${className} ${isListening ? "animate-pulse" : ""}`}
			title={
				title ||
				(locale === "hi"
					? "बोलकर खोजें (Voice Search)"
					: "Voice Search (Hindi / English)")
			}
			aria-label="Voice Search"
		>
			{isListening ? (
				<MicOff className="h-4 w-4" />
			) : (
				<Mic className="h-4 w-4 text-primary" />
			)}
		</Button>
	);
}
