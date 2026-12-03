"use client";

import { useState } from "react";
import { useTRPC } from "@/lib/trpc/client";
import {
	Search,
	MapPin,
	Navigation,
	CheckCircle2,
	AlertCircle,
	Loader2,
	Building2,
	Phone,
	Compass,
	ExternalLink,
	RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

export default function CustomerLocationTaggerPage() {
	const trpc = useTRPC();
	const [search, setSearch] = useState("");
	const [taggingId, setTaggingId] = useState<number | null>(null);
	const [accuracyInfo, setAccuracyInfo] = useState<string | null>(null);

	// Fetch customers
	const {
		data: customers = [],
		isLoading,
		refetch,
	} = trpc.driver.searchCustomersForLocation.useQuery({
		search,
		limit: 60,
	});

	const utils = trpc.useUtils();

	const updateLocationMutation = trpc.driver.updateCustomerLocation.useMutation({
		onSuccess: (res) => {
			toast.success("दुकान की लोकेशन सफलतापूर्वक सेव हो गई! (Location Saved)", {
				description: `Latitude: ${res.latitude}, Longitude: ${res.longitude}`,
			});
			utils.driver.searchCustomersForLocation.invalidate();
			utils.driver.getRouteStops.invalidate();
			utils.driver.getMobileDashboard.invalidate();
			setTaggingId(null);
		},
		onError: (err) => {
			toast.error(err.message || "लोकेशन सेव करने में त्रुटि हुई!");
			setTaggingId(null);
		},
	});

	const handleCaptureLocation = (customerId: number, customerName: string) => {
		if (typeof window === "undefined" || !navigator.geolocation) {
			toast.error("आपके ब्राउज़र/फोन में GPS सुविधा उपलब्ध नहीं है!");
			return;
		}

		setTaggingId(customerId);
		setAccuracyInfo("GPS सिग्नल प्राप्त किया जा रहा है...");

		navigator.geolocation.getCurrentPosition(
			(position) => {
				const lat = position.coords.latitude.toFixed(6);
				const lng = position.coords.longitude.toFixed(6);
				const acc = Math.round(position.coords.accuracy);

				setAccuracyInfo(`सटीकता: ±${acc} मीटर`);

				updateLocationMutation.mutate({
					customerId,
					latitude: lat,
					longitude: lng,
				});
			},
			(error) => {
				setTaggingId(null);
				setAccuracyInfo(null);
				let msg = "GPS लोकेशन नहीं मिल सकी।";
				if (error.code === error.PERMISSION_DENIED) {
					msg =
						"GPS की अनुमति अस्वीकृत की गई। कृपया ब्राउज़र/फोन सेटिंग्स में लोकेशन परमिशन Allow करें।";
				} else if (error.code === error.POSITION_UNAVAILABLE) {
					msg = "GPS सिग्नल उपलब्ध नहीं है। कृपया खुले स्थान पर जाएं।";
				} else if (error.code === error.TIMEOUT) {
					msg = "GPS सिग्नल टाइमआउट हुआ। कृपया दोबारा प्रयास करें।";
				}
				toast.error(msg);
			},
			{
				enableHighAccuracy: true,
				timeout: 15000,
				maximumAge: 0,
			},
		);
	};

	const openGoogleMaps = (lat: string, lng: string) => {
		const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
		window.open(url, "_blank");
	};

	return (
		<div className="min-h-screen bg-slate-50 p-3 sm:p-6 space-y-4 max-w-4xl mx-auto">
			{/* Top Header Card */}
			<div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-indigo-800 text-white p-5 rounded-2xl shadow-md">
				<div className="flex items-center justify-between">
					<div>
						<div className="flex items-center gap-2">
							<div className="p-2 bg-white/20 rounded-xl backdrop-blur-sm">
								<Compass className="h-6 w-6 text-white animate-spin-slow" />
							</div>
							<h1 className="text-xl sm:text-2xl font-bold tracking-tight">
								दुकान GPS लोकेशन टैगर
							</h1>
						</div>
						<p className="text-blue-100 text-xs sm:text-sm mt-1">
							दुकान पर खड़े होकर एक क्लिक में ग्राहक की सटीक लोकेशन (Latitude/Longitude)
							पिन करें।
						</p>
					</div>
					<button
						type="button"
						onClick={() => refetch()}
						className="p-2 bg-white/10 hover:bg-white/20 active:scale-95 rounded-xl transition flex items-center gap-1 text-xs"
						title="रिफ्रेश करें"
					>
						<RefreshCw className="h-4 w-4" />
						<span className="hidden sm:inline">रिफ्रेश</span>
					</button>
				</div>

				{/* Search Input Box */}
				<div className="mt-4 relative">
					<Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
					<input
						type="text"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder="दुकानदार का नाम, फ़ोन, कोड या पता खोजें..."
						className="w-full pl-11 pr-4 py-3 bg-white text-slate-900 rounded-xl text-sm font-medium placeholder:text-slate-400 shadow-inner focus:outline-none focus:ring-2 focus:ring-blue-400"
					/>
					{search && (
						<button
							type="button"
							onClick={() => setSearch("")}
							className="absolute right-3 top-1/2 -translate-y-1/2 text-xs bg-slate-200 hover:bg-slate-300 text-slate-700 px-2 py-1 rounded-md"
						>
							Clear
						</button>
					)}
				</div>
			</div>

			{/* Status Banner */}
			<div className="bg-blue-50 border border-blue-200 text-blue-900 px-4 py-2.5 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-2 shadow-sm">
				<div className="flex items-center gap-2">
					<MapPin className="h-4 w-4 text-blue-600 flex-shrink-0" />
					<span>
						जैसे ही आप लोकेशन सेट करेंगे, डिलीवरी और मैप में तुरंत वही GPS
						दिखाई देगा।
					</span>
				</div>
				<span className="font-semibold text-blue-700 whitespace-nowrap">
					कुल: {customers.length} ग्राहक
				</span>
			</div>

			{/* Customer Cards List */}
			{isLoading ? (
				<div className="bg-white rounded-2xl p-12 text-center shadow-sm border border-slate-200/80">
					<Loader2 className="h-8 w-8 animate-spin text-blue-600 mx-auto mb-3" />
					<p className="text-slate-600 font-medium">दुकानें लोड हो रही हैं...</p>
				</div>
			) : customers.length === 0 ? (
				<div className="bg-white rounded-2xl p-12 text-center shadow-sm border border-slate-200/80">
					<AlertCircle className="h-10 w-10 text-amber-500 mx-auto mb-3" />
					<p className="text-slate-800 font-semibold text-base">
						कोई दुकानदार नहीं मिला
					</p>
					<p className="text-slate-500 text-xs mt-1">
						कृपया कोई अन्य नाम, फ़ोन या कोड डालकर खोजें।
					</p>
				</div>
			) : (
				<div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
					{customers.map((cust) => {
						const hasLocation = Boolean(cust.latitude && cust.longitude);
						const isThisTagging = taggingId === cust.id;

						return (
							<div
								key={cust.id}
								className={`bg-white rounded-2xl p-4 border transition-all duration-200 shadow-sm hover:shadow-md flex flex-col justify-between ${
									hasLocation
										? "border-emerald-200/80 hover:border-emerald-300"
										: "border-slate-200 hover:border-blue-300"
								}`}
							>
								{/* Header info */}
								<div>
									<div className="flex items-start justify-between gap-2">
										<div className="flex items-start gap-2.5">
											<div
												className={`p-2.5 rounded-xl flex-shrink-0 ${
													hasLocation
														? "bg-emerald-50 text-emerald-600"
														: "bg-slate-100 text-slate-500"
												}`}
											>
												<Building2 className="h-5 w-5" />
											</div>
											<div>
												<h3 className="font-bold text-slate-900 text-base leading-snug">
													{cust.name}
												</h3>
												{cust.code && (
													<span className="inline-block mt-0.5 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
														#{cust.code}
													</span>
												)}
											</div>
										</div>

										{/* GPS Status Badge */}
										{hasLocation ? (
											<span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100/90 px-2.5 py-1 rounded-full whitespace-nowrap">
												<CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
												GPS सेट है
											</span>
										) : (
											<span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-100/80 px-2.5 py-1 rounded-full whitespace-nowrap">
												<AlertCircle className="h-3.5 w-3.5 text-amber-600" />
												लोकेशन नहीं है
											</span>
										)}
									</div>

									{/* Contact and Address */}
									<div className="mt-3 space-y-1.5 text-xs text-slate-600">
										{cust.phone && (
											<div className="flex items-center gap-1.5">
												<Phone className="h-3.5 w-3.5 text-slate-400 flex-shrink-0" />
												<a
													href={`tel:${cust.phone}`}
													className="font-medium hover:text-blue-600"
												>
													{cust.phone}
												</a>
											</div>
										)}
										<div className="flex items-start gap-1.5">
											<MapPin className="h-3.5 w-3.5 text-slate-400 mt-0.5 flex-shrink-0" />
											<p className="line-clamp-2 text-slate-600">
												{cust.address || "पता दर्ज नहीं है"}
												{cust.city ? `, ${cust.city}` : ""}
												{cust.pincode ? ` - ${cust.pincode}` : ""}
											</p>
										</div>

										{/* Display coordinates if available */}
										{hasLocation && (
											<div className="bg-slate-50 border border-slate-200/70 rounded-lg p-2 mt-2 text-[11px] font-mono text-slate-600 flex items-center justify-between">
												<span>
													📍 {cust.latitude}, {cust.longitude}
												</span>
												<button
													type="button"
													onClick={() =>
														openGoogleMaps(cust.latitude!, cust.longitude!)
													}
													className="text-blue-600 hover:text-blue-800 flex items-center gap-1 font-sans font-semibold underline text-[11px]"
												>
													मैप देखें <ExternalLink className="h-3 w-3" />
												</button>
											</div>
										)}
									</div>
								</div>

								{/* Action Buttons */}
								<div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
									<button
										type="button"
										disabled={isThisTagging}
										onClick={() => handleCaptureLocation(cust.id, cust.name)}
										className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] shadow-sm ${
											hasLocation
												? "bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300"
												: "bg-blue-600 hover:bg-blue-700 text-white"
										}`}
									>
										{isThisTagging ? (
											<>
												<Loader2 className="h-4 w-4 animate-spin" />
												<span>लोकेशन प्राप्त हो रही है...</span>
											</>
										) : (
											<>
												<MapPin className="h-4 w-4 text-current" />
												<span>
													{hasLocation
														? "लोकेशन दोबारा पिन करें"
														: "मेरी मौजूदा लोकेशन सेट करें"}
												</span>
											</>
										)}
									</button>

									{hasLocation && (
										<button
											type="button"
											onClick={() =>
												openGoogleMaps(cust.latitude!, cust.longitude!)
											}
											className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition active:scale-[0.98] shadow-sm"
											title="Google Maps में नेविगेट करें"
										>
											<Navigation className="h-4 w-4" />
											<span>मैप चालू करें</span>
										</button>
									)}
								</div>

								{isThisTagging && accuracyInfo && (
									<p className="text-[11px] text-blue-600 mt-2 font-medium text-center">
										{accuracyInfo}
									</p>
								)}
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}