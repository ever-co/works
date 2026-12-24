/**
 * Full names (`owner/name`) of the repositories a Work resolves to, whether or not they exist; a
 * delete of the Work goes by them. `null` for a role the Work's kind does not have.
 *
 * `owner` in the same answer is the account of the DATA repository. A list imported from another
 * account keeps its README and its website under its own one, so their names cannot be made from it.
 * The `*RepositoryFullName` fields are the record of what a create call of the Work made.
 */
export interface WorkRepositoryNames {
	data: string | null;
	markdown: string | null;
	website: string | null;
}
