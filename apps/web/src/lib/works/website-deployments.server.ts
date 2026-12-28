import 'server-only';
import { deployAPI, membersAPI, type DeployProvider } from '@/lib/api';
import { websiteDeploymentViews, type WebsiteDeploymentView } from './website-deployments';

async function readPeople(workId: string): Promise<Map<string, string>> {
    const people = new Map<string, string>();
    const team = await membersAPI.list(workId).catch(() => null);
    if (!team) return people;

    for (const member of team.members) {
        people.set(member.userId, member.username);
    }
    people.set(team.owner.id, team.owner.username);
    return people;
}

/** `null` when the deployments could not be read. A missing name of a person is no reason for that. */
export async function readWebsiteDeployments(
    workId: string,
    providers: readonly DeployProvider[],
): Promise<WebsiteDeploymentView[] | null> {
    const [listed, people] = await Promise.all([
        deployAPI.getDeployments(workId).catch(() => null),
        readPeople(workId),
    ]);
    if (!listed) return null;

    const names = {
        providers: new Map(providers.map(({ id, name }) => [id, name])),
        people,
    };
    return websiteDeploymentViews(listed.deployments, names, Date.now());
}
