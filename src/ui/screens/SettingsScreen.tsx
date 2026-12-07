import { SESSION_LENGTHS_MINUTES } from '../../config/tuning';
import type { AppStatus, Profile, ProfilePatch } from '../lib/backend';

export function SettingsScreen({
  profile,
  status,
  onSave,
}: {
  profile: Profile | null;
  status: AppStatus | null;
  onSave: (patch: ProfilePatch) => void;
}) {
  if (!profile) return <p className="text-stone-500">Loading…</p>;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <fieldset className="space-y-2">
        <legend className="font-medium">Daily session length</legend>
        <div className="flex gap-2">
          {SESSION_LENGTHS_MINUTES.map((m) => (
            <label
              key={m}
              className={`cursor-pointer rounded-md border px-4 py-2 text-sm ${
                profile.dailyMinutes === m ? 'border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900' : 'border-stone-300 dark:border-stone-700'
              }`}
            >
              <input type="radio" name="daily" className="sr-only" checked={profile.dailyMinutes === m} onChange={() => onSave({ dailyMinutes: m })} />
              {m} minutes
            </label>
          ))}
        </div>
      </fieldset>

      <section className="space-y-1 text-sm">
        <h2 className="font-medium">Online mode</h2>
        <p className="text-stone-600 dark:text-stone-400">
          Off. The app makes no network requests. Online mode (Claude for Sensei) arrives in Milestone 8 and will ask for confirmation.
        </p>
      </section>

      <section className="space-y-1 text-sm">
        <h2 className="font-medium">Data</h2>
        <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
          <dt className="text-stone-500">Data folder</dt>
          <dd className="font-mono text-xs break-all">{status?.dataDir ?? '…'}</dd>
          <dt className="text-stone-500">Database version</dt>
          <dd>{status?.db ? `v${status.db.toVersion}` : '—'}</dd>
          <dt className="text-stone-500">Last snapshot</dt>
          <dd className="font-mono text-xs break-all">{status?.db?.snapshot ?? 'none needed this launch'}</dd>
          <dt className="text-stone-500">App version</dt>
          <dd>{status?.appVersion ?? '…'}</dd>
        </dl>
      </section>
    </div>
  );
}
