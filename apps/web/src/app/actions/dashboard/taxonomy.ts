'use server';

import { workAPI, Category, Tag, Collection, TaxonomyEntryInput } from '@/lib/api';
import { getAuthFromCookie } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { ROUTES } from '@/lib/constants';
import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';

// Category CRUD operations

export async function createCategory(workId: string, data: TaxonomyEntryInput<Category>) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.createCategory(workId, data);

        if (response.status === 'success' && response.category) {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
                category: response.category,
            };
        }

        return {
            success: false,
            error: t('categories.createFailed'),
        };
    } catch (error) {
        console.error('Create category error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create category',
        };
    }
}

export async function updateCategory(
    workId: string,
    categoryId: string,
    data: TaxonomyEntryInput<Category>,
    currentName?: string,
) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.updateCategory(workId, categoryId, data, currentName);

        if (response.status === 'success' && response.category) {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
                category: response.category,
            };
        }

        return {
            success: false,
            error: t('categories.updateFailed'),
        };
    } catch (error) {
        console.error('Update category error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to update category',
        };
    }
}

export async function deleteCategory(workId: string, categoryId: string, currentName?: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.deleteCategory(workId, categoryId, currentName);

        if (response.status === 'success') {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
            };
        }

        return {
            success: false,
            error: t('categories.deleteFailed'),
        };
    } catch (error) {
        console.error('Delete category error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete category',
        };
    }
}

// Tag CRUD operations

export async function createTag(workId: string, data: Partial<Tag>) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.createTag(workId, data);

        if (response.status === 'success' && response.tag) {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
                tag: response.tag,
            };
        }

        return {
            success: false,
            error: t('tags.createFailed'),
        };
    } catch (error) {
        console.error('Create tag error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create tag',
        };
    }
}

export async function updateTag(
    workId: string,
    tagId: string,
    data: Partial<Tag>,
    currentName?: string,
) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.updateTag(workId, tagId, data, currentName);

        if (response.status === 'success' && response.tag) {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
                tag: response.tag,
            };
        }

        return {
            success: false,
            error: t('tags.updateFailed'),
        };
    } catch (error) {
        console.error('Update tag error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to update tag',
        };
    }
}

export async function deleteTag(workId: string, tagId: string, currentName?: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.deleteTag(workId, tagId, currentName);

        if (response.status === 'success') {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
            };
        }

        return {
            success: false,
            error: t('tags.deleteFailed'),
        };
    } catch (error) {
        console.error('Delete tag error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete tag',
        };
    }
}

// Collection CRUD operations

export async function createCollection(workId: string, data: TaxonomyEntryInput<Collection>) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.createCollection(workId, data);

        if (response.status === 'success' && response.collection) {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
                collection: response.collection,
            };
        }

        return {
            success: false,
            error: t('collections.createFailed'),
        };
    } catch (error) {
        console.error('Create collection error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create collection',
        };
    }
}

export async function updateCollection(
    workId: string,
    collectionId: string,
    data: TaxonomyEntryInput<Collection>,
    currentName?: string,
) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.updateCollection(workId, collectionId, data, currentName);

        if (response.status === 'success' && response.collection) {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
                collection: response.collection,
            };
        }

        return {
            success: false,
            error: t('collections.updateFailed'),
        };
    } catch (error) {
        console.error('Update collection error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to update collection',
        };
    }
}

export async function deleteCollection(workId: string, collectionId: string, currentName?: string) {
    const user = await getAuthFromCookie();
    if (!user) {
        redirect(ROUTES.AUTH_LOGIN);
    }

    const t = await getTranslations('dashboard.workDetail.items.taxonomy');
    try {
        const response = await workAPI.deleteCollection(workId, collectionId, currentName);

        if (response.status === 'success') {
            revalidatePath(`/works/${workId}/items`);
            revalidatePath(`/works/${workId}`);
            return {
                success: true,
            };
        }

        return {
            success: false,
            error: t('collections.deleteFailed'),
        };
    } catch (error) {
        console.error('Delete collection error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete collection',
        };
    }
}
