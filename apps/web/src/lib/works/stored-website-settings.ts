import type { getWebsiteSettings } from '@/app/actions/dashboard/works';

type WebsiteSettingsAnswer = Awaited<ReturnType<typeof getWebsiteSettings>>;

/** The settings as the Work stores them, or `null` when they could not be read. */
export function storedWebsiteSettings(answer: WebsiteSettingsAnswer) {
    if (!answer.success || !answer.data) {
        return null;
    }
    if (answer.data.unavailable) {
        return null;
    }
    return answer.data;
}
