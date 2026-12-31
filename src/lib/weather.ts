export interface LiveWeather {
  tempC: number;
  apparentC: number;
  condition: string;
  emoji: string;
  isRainy: boolean;
  isHot: boolean;
  isCool: boolean;
  windKmh: number;
  fetchedAt: number;
  locationLabel: string;
}

function describeWmoCode(code: number, isDay: boolean): {
  condition: string;
  emoji: string;
  isRainy: boolean;
} {
  if (code === 0) return { condition: isDay ? 'Clear & sunny' : 'Clear night', emoji: isDay ? '☀️' : '🌙', isRainy: false };
  if (code === 1 || code === 2) return { condition: isDay ? 'Partly cloudy' : 'Calm & cloudy', emoji: isDay ? '⛅' : '☁️', isRainy: false };
  if (code === 3) return { condition: 'Overcast & cozy', emoji: '☁️', isRainy: false };
  if (code === 45 || code === 48) return { condition: 'Misty / foggy', emoji: '🌫️', isRainy: false };
  if (code >= 51 && code <= 57) return { condition: 'Light drizzle', emoji: '🌦️', isRainy: true };
  if (code >= 61 && code <= 65) return { condition: 'Rainy', emoji: '🌧️', isRainy: true };
  if (code >= 66 && code <= 67) return { condition: 'Cold rain', emoji: '🌧️', isRainy: true };
  if (code >= 80 && code <= 82) return { condition: 'Rain showers', emoji: '🌧️', isRainy: true };
  if (code >= 95) return { condition: 'Thunderstorm', emoji: '⛈️', isRainy: true };
  return { condition: 'Pleasant', emoji: '🌤️', isRainy: false };
}

export async function fetchLiveWeather(
  lat: number,
  lng: number,
  locationLabel: string
): Promise<LiveWeather | null> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
    lat
  )}&longitude=${encodeURIComponent(
    lng
  )}&current=temperature_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&timezone=auto`;

  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const cur = data?.current;
    if (!cur) return null;

    const tempC = Math.round(Number(cur.temperature_2m ?? 24));
    const apparentC = Math.round(Number(cur.apparent_temperature ?? tempC));
    const code = Number(cur.weather_code ?? 0);
    const isDay = Boolean(cur.is_day);
    const windKmh = Math.round(Number(cur.wind_speed_10m ?? 0));
    const { condition, emoji, isRainy } = describeWmoCode(code, isDay);

    return {
      tempC,
      apparentC,
      condition,
      emoji,
      isRainy,
      isHot: tempC >= 31,
      isCool: tempC <= 20,
      windKmh,
      fetchedAt: Date.now(),
      locationLabel,
    };
  } catch {
    return null;
  }
}

export function getTimeContext(): string {
  const now = new Date();
  const weekday = now.toLocaleDateString('en-IN', { weekday: 'long' });
  const hour = now.getHours();
  const timeStr = now.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
  let slot = 'afternoon';
  if (hour >= 5 && hour < 11) slot = 'morning';
  else if (hour >= 11 && hour < 15) slot = 'midday / lunch';
  else if (hour >= 15 && hour < 18) slot = 'late afternoon / chai time';
  else if (hour >= 18 && hour < 21) slot = 'evening / dinner';
  else slot = 'late night';
  return `${weekday}, ${timeStr} (${slot})`;
}
