import { site } from '../config/site';

export function getPageTitle(title?: string): string {
  const trimmed = title?.trim();
  return trimmed ? `${trimmed} | ${site.name}` : site.name;
}
