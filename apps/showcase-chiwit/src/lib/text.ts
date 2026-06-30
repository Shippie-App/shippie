/** "1 small thing" / "3 small things". Count + correctly inflected noun. */
export function pluralize(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
