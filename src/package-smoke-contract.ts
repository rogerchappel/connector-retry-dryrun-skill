export function assertPackageContract({ files, required, forbidden }: {
  files: Set<string>;
  required: string[];
  forbidden: string[];
}): void {
  const missing = required.filter((file) => !files.has(file));
  const unexpected = forbidden.filter((file) => files.has(file));
  if (missing.length || unexpected.length) {
    const details = [
      ...(missing.length ? [`missing files:\n${missing.join("\n")}`] : []),
      ...(unexpected.length ? [`unexpectedly packed:\n${unexpected.join("\n")}`] : [])
    ];
    throw new Error(`Package smoke failed; ${details.join("\n")}`);
  }
}
