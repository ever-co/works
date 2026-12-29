/** Room for Skills in one content run, in tokens. An Agent run gets the same when nothing else is set. */
export const GENERATOR_SKILLS_TOKEN_CAP = 4000;

const CHARACTERS_PER_TOKEN = 4;

/** Whether the text of a Skill fits into a content run on its own. A longer one is left out whole. */
export function fitsContentRun(skillText: string): boolean {
	const tokens = Math.ceil(skillText.length / CHARACTERS_PER_TOKEN);
	return tokens <= GENERATOR_SKILLS_TOKEN_CAP;
}
