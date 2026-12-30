/** Why a change of a document was refused, where the screen can say more than "not saved". */
export type KbSaveProblem = 'conflict' | 'locked' | 'pathTaken' | 'forbidden' | 'signedOut';
