const ROWS = [0, 1, 2];
const BLOCK = 'animate-pulse rounded bg-surface-secondary dark:bg-surface-secondary-dark';

/** The outline of the account list while the page is being read. */
export default function ModelsSettingsLoading() {
    return (
        <div className="space-y-6" aria-busy="true">
            <div className="space-y-2">
                <div className={`h-6 w-32 ${BLOCK}`} />
                <div className={`h-4 w-full max-w-md ${BLOCK}`} />
            </div>
            <div className="divide-y divide-border/60 rounded-lg border border-border dark:divide-border-dark/60 dark:border-border-dark">
                {ROWS.map((row) => (
                    <div key={row} className="space-y-2 p-4">
                        <div className={`h-4 w-40 ${BLOCK}`} />
                        <div className={`h-3 w-56 max-w-full ${BLOCK}`} />
                    </div>
                ))}
            </div>
        </div>
    );
}
