export function getAutomaticTheme(date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date));
  return hour >= 5 && hour < 12 ? "light" : "dark";
}
