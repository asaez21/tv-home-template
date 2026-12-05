import type { IconName } from '../components/Icon';

export interface WidgetDef {
  id: string;
  name: string;
  desc: string;
  icon: IconName;
}

export const WIDGETS: WidgetDef[] = [
  { id: 'cameras', name: 'Cameras', desc: 'Live feeds and motion', icon: 'camera' },
  { id: 'weather', name: 'Weather', desc: 'Now and 5-day forecast', icon: 'cloud' },
  { id: 'calendar', name: 'Calendar', desc: 'Next three events', icon: 'calendar' },
  { id: 'car', name: 'Car', desc: 'Battery, range, locks', icon: 'car' },
  { id: 'markets', name: 'Markets', desc: 'Your stock watchlist', icon: 'chart' },
  { id: 'controls', name: 'Home controls', desc: 'Lights, locks, thermostat', icon: 'bulb' },
  { id: 'network', name: 'Internet', desc: 'Speed test and Wi-Fi signal', icon: 'wifi' },
  { id: 'energy', name: 'Energy', desc: 'Solar and battery', icon: 'bolt' },
  { id: 'deliveries', name: 'Deliveries', desc: 'Packages arriving today', icon: 'box' },
  { id: 'sports', name: 'Sports', desc: 'Live scores for your teams', icon: 'ball' },
  { id: 'headlines', name: 'Headlines', desc: 'Top stories', icon: 'news' },
  { id: 'air', name: 'Air quality', desc: 'AQI and humidity for your town', icon: 'air' }
];

export const MAX_WIDGETS = 5;

export const ROOMS: { name: string; devices: string[]; here?: boolean }[] = [
  { name: 'Living room', devices: ['This TV', 'Lights', 'Thermostat'], here: true },
  { name: 'Kitchen', devices: ['Lights', 'Speaker'] },
  { name: 'Bedroom', devices: ['Lights', 'Blinds'] },
  { name: "Kids' room", devices: ['Light'] },
  { name: 'Office', devices: ['Light'] },
  { name: 'Garage', devices: ['Door', 'Car charger'] },
  { name: 'Outside', devices: ['Cameras', 'Porch light'] }
];

export interface DeviceKind {
  id: string;
  name: string;
  examples: string;
  icon: IconName;
}

export const DEVICE_KINDS: DeviceKind[] = [
  { id: 'cameras', name: 'Cameras', examples: 'Doorbells, security cams', icon: 'camera' },
  { id: 'car', name: 'Car', examples: 'Electric cars, chargers', icon: 'car' },
  { id: 'energy', name: 'Energy', examples: 'Solar, home battery', icon: 'bolt' },
  { id: 'climate', name: 'Lights & climate', examples: 'Bulbs, thermostats', icon: 'bulb' },
  { id: 'locks', name: 'Locks & alarm', examples: 'Smart locks, alarms', icon: 'lock' },
  { id: 'network', name: 'Network', examples: 'Wi-Fi routers, mesh', icon: 'wifi' },
  { id: 'calendar', name: 'Calendar', examples: 'Family calendars', icon: 'calendar' },
  { id: 'deliveries', name: 'Deliveries', examples: 'Package tracking', icon: 'box' }
];

export const AVATAR_COLORS = ['#3D6FA8', '#2F7A5B', '#B4533A', '#7A5BB4', '#A8772A', '#4F5B6E'];
