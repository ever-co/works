import { useTranslations } from 'next-intl';
import { isNamedTool, TOOL_NAMES } from './breakdown.shared';

/** The name of a kind of call, or its key for one that came after this page was built. */
export function useToolName(): (key: string) => string {
    const t = useTranslations('dashboard.settings.breakdown.tools');
    return (key) => {
        if (isNamedTool(key)) return t(TOOL_NAMES[key]);
        return key;
    };
}
