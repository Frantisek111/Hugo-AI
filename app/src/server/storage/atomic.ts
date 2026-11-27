import { randomUUID } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';

export function writeAtomic(target: string, content: string, beforeReplace?: () => void): void {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    beforeReplace?.();
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}
