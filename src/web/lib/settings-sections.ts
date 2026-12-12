// Modified for Nod versión Jarvis. Original: https://github.com/n8n-io/nod
import {
  Bell,
  Brain,
  Gauge,
  KeyRound,
  ListChecks,
  Mic,
  Monitor,
  Settings,
  ShieldCheck,
  Vault,
} from '../components/icons';

export const settingsSections = [
  { id: 'general', label: 'General', path: '/settings', icon: Settings },
  { id: 'notifications', label: 'Notifications', path: '/settings/notifications', icon: Bell },
  { id: 'models', label: 'Models', path: '/settings/models', icon: KeyRound },
  { id: 'voice', label: 'Voice & audio', path: '/settings/voice', icon: Mic },
  { id: 'memory', label: 'Memory', path: '/settings/memory', icon: Brain },
  { id: 'skills', label: 'Skills', path: '/settings/skills', icon: ListChecks },
  {
    id: 'computer',
    label: 'Computer use',
    path: '/settings/computer-use',
    icon: Monitor,
  },
  { id: 'privacy', label: 'Privacy & data', path: '/settings/privacy', icon: ShieldCheck },
] as const;

export function isSettingsPage(path: string) {
  return settingsSections.some((section) => section.path === path);
}

export const settingsPages = [
  { path: '/usage', label: 'Usage', icon: Gauge },
  { path: '/vault', label: 'Vault', icon: Vault },
] as const;

export function isSettingsListPage(path: string) {
  return settingsPages.some((page) => page.path === path);
}
