import { describeAreaStrings } from './area-strings';

describeAreaStrings({
    name: 'Mission live runs',
    root: 'dashboard.missionDetail.liveRuns',
    numericValues: { count: 3 },
    requirePluralForms: true,
});
