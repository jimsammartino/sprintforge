export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function resolveArtifactPath(workspacePath: string | undefined, filePath: string): string {
  if (/^([a-zA-Z]:[\\/]|\/)/.test(filePath)) return filePath;
  if (!workspacePath) return filePath;
  const base = workspacePath.replace(/[\\/]+$/, '');
  const sep = base.includes('\\') ? '\\' : '/';
  const cleanRel = filePath.replace(/^[\\/]+/, '').replace(/[\\/]/g, sep);
  return `${base}${sep}${cleanRel}`;
}

export function formatArtifactKindLabel(kind?: string): string | null {
  if (!kind) return null;
  const labels: Record<string, string> = {
    process_diagram: 'Process Diagram',
    ui_wireframe: 'UI Wireframe',
    specification: 'Specification',
    flowchart: 'Flowchart',
    diagram: 'Diagram',
    sample_data: 'Sample Data',
    email: 'Email',
    other: 'Attachment',
  };
  return labels[kind] ?? kind;
}
