// "Download my data" (Profile.tsx) and an Admin's export for a member
// (AdminUserProfileModal.tsx) - the API's JSON saved as a file.
export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportFilename(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "member";
  return `practical-philosophy-data-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
}
