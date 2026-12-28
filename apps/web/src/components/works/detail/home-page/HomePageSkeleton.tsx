const CARDS = ['site', 'hero', 'features'];

/** Holds the place of the cards while the copy is read from the repository. */
export function HomePageSkeleton({ label }: { label: string }) {
    return (
        <div role="status" aria-label={label} className="space-y-4">
            {CARDS.map((card) => (
                <div
                    key={card}
                    className="space-y-4 rounded-lg border border-card-border p-5 dark:border-border-secondary-dark"
                >
                    <div className="h-4 w-1/4 animate-pulse rounded bg-muted dark:bg-muted/30" />
                    <div className="h-9 w-full animate-pulse rounded bg-muted dark:bg-muted/30" />
                    <div className="h-20 w-full animate-pulse rounded bg-muted dark:bg-muted/30" />
                </div>
            ))}
        </div>
    );
}
