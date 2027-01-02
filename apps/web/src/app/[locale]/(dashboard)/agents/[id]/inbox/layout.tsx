/**
 * The margins every other tab of an Agent has, for the inbox, one email and the composer.
 * On a phone the emails keep the whole width: an address needs it to stay on one line.
 */
export default function AgentInboxLayout({ children }: { children: React.ReactNode }) {
    return <div className="mx-auto max-w-screen-2xl py-6 md:px-6">{children}</div>;
}
