/* MagicMirror² config – Home Calendar 2.2.0 (Docker)
 * Calendars, layout, weather and news are set from your phone:  http://<pi-ip>:8080/mmc
 * Settings saved there override the defaults below.
 * After editing THIS file:  magic-calendar restart
 *
 * Screen layout (custom.css puts the three top regions in one row above the calendar):
 *   weather (top_left) · date + clock (top_center) · local news (top_right)
 *   calendar (top_bar), with the colour legend and, bottom right, the settings address + QR code
 */
let config = {
	// MagicMirror² itself only answers on the Pi. Other devices come in through MMM-HomeGate on
	// port 8080, which asks for the settings PIN before it shows the calendar. The TV doesn't need it.
	address: "127.0.0.1",
	port: 8081,
	basePath: "/",
	ipWhitelist: [],             // everything arrives from 127.0.0.1 now; the PIN does the gatekeeping
	useHttps: false,

	language: "en",
	locale: "en-US",
	timeFormat: 12,
	units: "imperial",

	modules: [
		{ module: "MMM-HomeGate" },    // PIN in front of the calendar for phones and laptops (2.2.0)
		{ module: "MMM-ScreenSize" },  // fits everything to the TV (phone page → Screen size)
		{
			module: "MMM-HomeInfo",
			position: "top_left",
			config: { show: "weather" }  // location and °F/°C: phone page → Weather & news
		},
		{
			module: "clock",
			position: "top_center",
			config: { displaySeconds: false, showWeek: false }
		},
		{
			module: "MMM-HomeInfo",
			position: "top_right",
			config: { show: "news" }     // news links: phone page → Weather & news
		},
		{
			module: "MMM-MultiCalendar",
			position: "top_bar",         // full width, below the weather / clock / news row
			config: {
				view: "days1",             // phone page → Layout
				daysAhead: 2,
				maxEvents: 12,
				updateInterval: 300,       // refresh feeds every 5 minutes
				timeFormat: 12,
				weekStartsOnMonday: false,
				showLegend: true,
				showLocation: true,
				showEndTime: false,
				maxEventsPerDayCell: 3,
				excludeKeywords: [],
				showSettingsLink: "qr",    // "qr" | "text" | "none"
				title: "Home Calendar"
			}
		}
	]
};

/*************** DO NOT EDIT THE LINE BELOW ***************/
if (typeof module !== "undefined") { module.exports = config; }
