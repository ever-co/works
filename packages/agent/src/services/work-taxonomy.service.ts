import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { DataGeneratorService } from '@src/generators/data-generator/data-generator.service';
import { WorkOwnershipService } from './work-ownership.service';
import {
    CreateCategoryDto,
    UpdateCategoryDto,
    CreateCollectionDto,
    UpdateCollectionDto,
    CreateTagDto,
    UpdateTagDto,
} from '@src/dto';
import type { Category, Collection, Tag } from '@ever-works/contracts';
import { User } from '@src/entities/user.entity';
import { UserRepository } from '@src/database/repositories/user.repository';
import { slugifyText } from '@src/utils/text.utils';
import { WorkGenerationHistoryRepository } from '@src/database/repositories/work-generation-history.repository';
import { GenerateStatusType } from '@src/entities/types';
import { WorkHistoryActivityType, type WorkHistoryChangeEntry } from '@ever-works/contracts/api';
import { buildWorkChangelog } from '@src/utils/work-changelog.utils';
import { sanitizeSvg } from './category-icon/svg-sanitizer';
import { findTaxonomyEntry, isNameTaken } from './taxonomy-entry';

/** Lists put entries without a priority last. A stored null would count as a number and come first. */
function storedPriority(priority: number | null | undefined): number | undefined {
    return priority ?? undefined;
}

/**
 * Service for managing work taxonomy (categories and tags).
 * Handles CRUD operations for categories and tags stored in the data repository.
 */
@Injectable()
export class WorkTaxonomyService {
    constructor(
        private readonly dataGenerator: DataGeneratorService,
        private readonly ownershipService: WorkOwnershipService,
        private readonly userRepository: UserRepository,
        private readonly generationHistoryRepository: WorkGenerationHistoryRepository,
    ) {}

    private async ensureUser(userId: string): Promise<User> {
        const user = await this.userRepository.findById(userId);
        if (!user) {
            throw new NotFoundException(`User not found: ${userId}`);
        }
        return user;
    }

    /**
     * Run user-supplied icon_svg through the same sanitizer the generator
     * pipeline uses. The frontend renders this via dangerouslySetInnerHTML
     * (see CategoriesTab), so unsanitized input is a stored-XSS sink for
     * any user with write access. Return shape:
     *   - `undefined`  → field was not supplied; caller must skip the spread.
     *   - `''`         → caller explicitly cleared the icon.
     *   - `'<svg…/>'`  → sanitized SVG safe for inline injection.
     */
    /**
     * Three-state sanitiser for the `icon_svg` field on taxonomy
     * create/update DTOs. The output is what the downstream YAML
     * writer compares against — and it relies on the three distinct
     * sentinel values:
     *
     *  - `undefined` ← caller did not provide the field; writer
     *    preserves whatever was already on disk (no-op).
     *  - `''` (empty string) ← caller explicitly asked to clear the
     *    icon; writer removes the YAML key.
     *  - sanitised SVG string ← caller provided a new icon; writer
     *    overwrites the YAML key with this value.
     *
     * On a sanitiser failure other than "empty" (script tag, bad
     * URL scheme, etc.) throws a 400 — this is the right boundary
     * for the API contract since the operator should see a clear
     * "your SVG was rejected" error instead of silently saving an
     * unsafe icon. The trim + empty-trim path is what maps both
     * `'   '` and `''` to the explicit-clear sentinel.
     */
    private sanitizeIconSvgInput(input: string | undefined): string | undefined {
        if (input === undefined) return undefined;
        const trimmed = input.trim();
        if (!trimmed) return '';
        const result = sanitizeSvg(trimmed);
        if (result.ok === true) return result.svg;
        if (result.reason === 'empty') return '';
        throw new BadRequestException(`Invalid icon_svg: ${result.reason}`);
    }

    private async recordTaxonomyHistory(params: {
        workId: string;
        userId: string;
        activityType: WorkHistoryActivityType;
        entries: WorkHistoryChangeEntry[];
        summary: string;
    }): Promise<void> {
        const now = new Date();

        await this.generationHistoryRepository.createEntry({
            workId: params.workId,
            userId: params.userId,
            status: GenerateStatusType.GENERATED,
            startedAt: now,
            finishedAt: now,
            durationInSeconds: 0,
            triggeredBy: 'user',
            activityType: params.activityType,
            changelog: buildWorkChangelog(params.entries, params.summary),
        });
    }

    // ============================================
    // Categories
    // ============================================

    async getCategories(workId: string, userId: string): Promise<Category[]> {
        const { work } = await this.ownershipService.ensureAccess(workId, userId);
        const user = await this.ensureUser(userId);

        const data = await this.dataGenerator.getCategoriesTags(work, user);
        return data.categories || [];
    }

    async createCategory(
        workId: string,
        dto: CreateCategoryDto,
        userId: string,
    ): Promise<{ status: string; category: Category }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, checking the name against the list it holds then
        const newCategory = await this.dataGenerator.changeCategories(work, user, (categories) => {
            // Check for duplicate name
            const normalizedName = dto.name.toLowerCase().trim();
            if (categories.some((c) => c.name.toLowerCase() === normalizedName)) {
                throw new BadRequestException('A category with this name already exists');
            }

            // Create new category with slugified ID to match item category references
            const created: Category = {
                id: slugifyText(dto.name.trim()),
                name: dto.name.trim(),
                description: dto.description?.trim(),
                icon_url: dto.icon_url?.trim(),
                icon_svg: this.sanitizeIconSvgInput(dto.icon_svg),
                priority: storedPriority(dto.priority),
            };

            return { entries: [...categories, created], result: created };
        });

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.CATEGORY_CHANGE,
            entries: [
                {
                    entityType: 'category',
                    action: 'added',
                    name: newCategory.name,
                    slug: newCategory.id,
                },
            ],
            summary: `Category added: ${newCategory.name}`,
        });

        return {
            status: 'success',
            category: newCategory,
        };
    }

    async updateCategory(
        workId: string,
        categoryId: string,
        dto: UpdateCategoryDto,
        userId: string,
        currentName?: string,
    ): Promise<{ status: string; category: Category }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, changing the entry in the list it holds then
        const updatedCategory = await this.dataGenerator.changeCategories(
            work,
            user,
            (categories) => {
                // Find the category to update
                const categoryIndex = findTaxonomyEntry(
                    categories,
                    categoryId,
                    currentName,
                    'category',
                );

                // Check for duplicate name if name is being changed
                if (dto.name && isNameTaken(categories, categoryIndex, dto.name)) {
                    throw new BadRequestException('A category with this name already exists');
                }

                // Update category
                const updated: Category = {
                    ...categories[categoryIndex],
                    ...(dto.name && { name: dto.name.trim() }),
                    ...(dto.description !== undefined && { description: dto.description?.trim() }),
                    ...(dto.icon_url !== undefined && { icon_url: dto.icon_url?.trim() }),
                    ...(dto.icon_svg !== undefined && {
                        icon_svg: this.sanitizeIconSvgInput(dto.icon_svg),
                    }),
                    ...(dto.priority !== undefined && { priority: storedPriority(dto.priority) }),
                };

                categories[categoryIndex] = updated;

                return { entries: categories, result: updated };
            },
        );

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.CATEGORY_CHANGE,
            entries: [
                {
                    entityType: 'category',
                    action: 'updated',
                    name: updatedCategory.name,
                    slug: updatedCategory.id,
                    fieldsChanged: Object.keys(dto).filter(
                        (key) =>
                            (dto as Record<string, unknown>)[key] !== undefined &&
                            ['name', 'description', 'icon_url', 'icon_svg', 'priority'].includes(
                                key,
                            ),
                    ),
                },
            ],
            summary: `Category updated: ${updatedCategory.name}`,
        });

        return {
            status: 'success',
            category: updatedCategory,
        };
    }

    async deleteCategory(
        workId: string,
        categoryId: string,
        userId: string,
        currentName?: string,
    ): Promise<{ status: string; message: string }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, removing the entry from the list it holds then
        const removedCategory = await this.dataGenerator.changeCategories(
            work,
            user,
            (categories) => {
                // Find the category
                const categoryIndex = findTaxonomyEntry(
                    categories,
                    categoryId,
                    currentName,
                    'category',
                );

                const removed = categories[categoryIndex];
                // Remove category
                categories.splice(categoryIndex, 1);

                return { entries: categories, result: removed };
            },
        );

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.CATEGORY_CHANGE,
            entries: [
                {
                    entityType: 'category',
                    action: 'removed',
                    name: removedCategory.name,
                    slug: removedCategory.id,
                },
            ],
            summary: `Category removed: ${removedCategory.name}`,
        });

        return {
            status: 'success',
            message: 'Category deleted successfully',
        };
    }

    // ============================================
    // Tags
    // ============================================

    async getTags(workId: string, userId: string): Promise<Tag[]> {
        const { work } = await this.ownershipService.ensureAccess(workId, userId);
        const user = await this.ensureUser(userId);

        const data = await this.dataGenerator.getCategoriesTags(work, user);
        return data.tags || [];
    }

    async createTag(
        workId: string,
        dto: CreateTagDto,
        userId: string,
    ): Promise<{ status: string; tag: Tag }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, checking the name against the list it holds then
        const newTag = await this.dataGenerator.changeTags(work, user, (tags) => {
            // Check for duplicate name
            const normalizedName = dto.name.toLowerCase().trim();
            if (tags.some((t) => t.name.toLowerCase() === normalizedName)) {
                throw new BadRequestException('A tag with this name already exists');
            }

            // Create new tag with slugified ID to match item tag references
            const created: Tag = {
                id: slugifyText(dto.name.trim()),
                name: dto.name.trim(),
            };

            return { entries: [...tags, created], result: created };
        });

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.TAG_CHANGE,
            entries: [
                {
                    entityType: 'tag',
                    action: 'added',
                    name: newTag.name,
                    slug: newTag.id,
                },
            ],
            summary: `Tag added: ${newTag.name}`,
        });

        return {
            status: 'success',
            tag: newTag,
        };
    }

    async updateTag(
        workId: string,
        tagId: string,
        dto: UpdateTagDto,
        userId: string,
        currentName?: string,
    ): Promise<{ status: string; tag: Tag }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, changing the entry in the list it holds then
        const updatedTag = await this.dataGenerator.changeTags(work, user, (tags) => {
            // Find the tag to update
            const tagIndex = findTaxonomyEntry(tags, tagId, currentName, 'tag');

            // Check for duplicate name if name is being changed
            if (dto.name && isNameTaken(tags, tagIndex, dto.name)) {
                throw new BadRequestException('A tag with this name already exists');
            }

            // Update tag
            const updated: Tag = {
                ...tags[tagIndex],
                ...(dto.name && { name: dto.name.trim() }),
            };

            tags[tagIndex] = updated;

            return { entries: tags, result: updated };
        });

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.TAG_CHANGE,
            entries: [
                {
                    entityType: 'tag',
                    action: 'updated',
                    name: updatedTag.name,
                    slug: updatedTag.id,
                    fieldsChanged: Object.keys(dto).filter(
                        (key) => (dto as Record<string, unknown>)[key] !== undefined,
                    ),
                },
            ],
            summary: `Tag updated: ${updatedTag.name}`,
        });

        return {
            status: 'success',
            tag: updatedTag,
        };
    }

    async deleteTag(
        workId: string,
        tagId: string,
        userId: string,
        currentName?: string,
    ): Promise<{ status: string; message: string }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, removing the entry from the list it holds then
        const removedTag = await this.dataGenerator.changeTags(work, user, (tags) => {
            // Find the tag
            const tagIndex = findTaxonomyEntry(tags, tagId, currentName, 'tag');

            const removed = tags[tagIndex];
            // Remove tag
            tags.splice(tagIndex, 1);

            return { entries: tags, result: removed };
        });

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.TAG_CHANGE,
            entries: [
                {
                    entityType: 'tag',
                    action: 'removed',
                    name: removedTag.name,
                    slug: removedTag.id,
                },
            ],
            summary: `Tag removed: ${removedTag.name}`,
        });

        return {
            status: 'success',
            message: 'Tag deleted successfully',
        };
    }

    // ============================================
    // Collections
    // ============================================

    async getCollections(workId: string, userId: string): Promise<Collection[]> {
        const { work } = await this.ownershipService.ensureAccess(workId, userId);
        const user = await this.ensureUser(userId);

        const data = await this.dataGenerator.getCategoriesTags(work, user);
        return data.collections || [];
    }

    async createCollection(
        workId: string,
        dto: CreateCollectionDto,
        userId: string,
    ): Promise<{ status: string; collection: Collection }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, checking the name against the list it holds then
        const newCollection = await this.dataGenerator.changeCollections(
            work,
            user,
            (collections) => {
                // Check for duplicate name
                const normalizedName = dto.name.toLowerCase().trim();
                if (collections.some((c) => c.name.toLowerCase() === normalizedName)) {
                    throw new BadRequestException('A collection with this name already exists');
                }

                // Create new collection with slugified ID
                const created: Collection = {
                    id: slugifyText(dto.name.trim()),
                    name: dto.name.trim(),
                    description: dto.description?.trim(),
                    icon_url: dto.icon_url?.trim(),
                    icon_svg: this.sanitizeIconSvgInput(dto.icon_svg),
                    priority: storedPriority(dto.priority),
                };

                return { entries: [...collections, created], result: created };
            },
        );

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.COLLECTION_CHANGE,
            entries: [
                {
                    entityType: 'collection',
                    action: 'added',
                    name: newCollection.name,
                    slug: newCollection.id,
                },
            ],
            summary: `Collection added: ${newCollection.name}`,
        });

        return {
            status: 'success',
            collection: newCollection,
        };
    }

    async updateCollection(
        workId: string,
        collectionId: string,
        dto: UpdateCollectionDto,
        userId: string,
        currentName?: string,
    ): Promise<{ status: string; collection: Collection }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, changing the entry in the list it holds then
        const updatedCollection = await this.dataGenerator.changeCollections(
            work,
            user,
            (collections) => {
                // Find the collection to update
                const collectionIndex = findTaxonomyEntry(
                    collections,
                    collectionId,
                    currentName,
                    'collection',
                );

                // Check for duplicate name if name is being changed
                if (dto.name && isNameTaken(collections, collectionIndex, dto.name)) {
                    throw new BadRequestException('A collection with this name already exists');
                }

                // Update collection
                const updated: Collection = {
                    ...collections[collectionIndex],
                    ...(dto.name && { name: dto.name.trim() }),
                    ...(dto.description !== undefined && { description: dto.description?.trim() }),
                    ...(dto.icon_url !== undefined && { icon_url: dto.icon_url?.trim() }),
                    ...(dto.icon_svg !== undefined && {
                        icon_svg: this.sanitizeIconSvgInput(dto.icon_svg),
                    }),
                    ...(dto.priority !== undefined && { priority: storedPriority(dto.priority) }),
                };

                collections[collectionIndex] = updated;

                return { entries: collections, result: updated };
            },
        );

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.COLLECTION_CHANGE,
            entries: [
                {
                    entityType: 'collection',
                    action: 'updated',
                    name: updatedCollection.name,
                    slug: updatedCollection.id,
                    fieldsChanged: Object.keys(dto).filter(
                        (key) =>
                            (dto as Record<string, unknown>)[key] !== undefined &&
                            ['name', 'description', 'icon_url', 'icon_svg', 'priority'].includes(
                                key,
                            ),
                    ),
                },
            ],
            summary: `Collection updated: ${updatedCollection.name}`,
        });

        return {
            status: 'success',
            collection: updatedCollection,
        };
    }

    async deleteCollection(
        workId: string,
        collectionId: string,
        userId: string,
        currentName?: string,
    ): Promise<{ status: string; message: string }> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, userId);
        const user = await this.ensureUser(userId);

        // Save to data repository, removing the entry from the list it holds then
        const removedCollection = await this.dataGenerator.changeCollections(
            work,
            user,
            (collections) => {
                // Find the collection
                const collectionIndex = findTaxonomyEntry(
                    collections,
                    collectionId,
                    currentName,
                    'collection',
                );

                const removed = collections[collectionIndex];
                // Remove collection
                collections.splice(collectionIndex, 1);

                return { entries: collections, result: removed };
            },
        );

        await this.recordTaxonomyHistory({
            workId,
            userId,
            activityType: WorkHistoryActivityType.COLLECTION_CHANGE,
            entries: [
                {
                    entityType: 'collection',
                    action: 'removed',
                    name: removedCollection.name,
                    slug: removedCollection.id,
                },
            ],
            summary: `Collection removed: ${removedCollection.name}`,
        });

        return {
            status: 'success',
            message: 'Collection deleted successfully',
        };
    }
}
