import 'reflect-metadata';
import {
    CreateCategoryDto,
    CreateCollectionDto,
    CreateTagDto,
    UpdateCategoryDto,
    UpdateCollectionDto,
    UpdateTagDto,
} from './taxonomy.dto';

/**
 * The tools of the MCP server take their arguments from the OpenAPI document. A field that is not
 * described there is never offered and never sent, so `create_category` would have no name.
 */

type Dto = new () => object;
type Described = { required?: boolean; nullable?: boolean; type?: unknown };

/** Where `@nestjs/swagger` keeps what it was told about a class and its fields. */
const FIELDS = 'swagger/apiModelPropertiesArray';
const FIELD = 'swagger/apiModelProperties';

function fieldsOf(dto: Dto): string[] {
    const fields: string[] = Reflect.getMetadata(FIELDS, dto.prototype) ?? [];
    return fields.map((field) => field.replace(/^:/, ''));
}

function describedField(dto: Dto, field: string): Described {
    return Reflect.getMetadata(FIELD, dto.prototype, field);
}

const ENTRY_FIELDS = ['name', 'description', 'icon_url', 'icon_svg', 'priority'];

describe('categories, tags and collections in the OpenAPI document', () => {
    it.each<[string, Dto, string[]]>([
        ['CreateCategoryDto', CreateCategoryDto, ENTRY_FIELDS],
        ['UpdateCategoryDto', UpdateCategoryDto, ENTRY_FIELDS],
        ['CreateCollectionDto', CreateCollectionDto, ENTRY_FIELDS],
        ['UpdateCollectionDto', UpdateCollectionDto, ENTRY_FIELDS],
        ['CreateTagDto', CreateTagDto, ['name']],
        ['UpdateTagDto', UpdateTagDto, ['name']],
    ])('%s shows every field it takes', (_name, dto, expected) => {
        expect(fieldsOf(dto)).toEqual(expected);
    });

    it.each<[string, Dto, boolean]>([
        ['CreateCategoryDto', CreateCategoryDto, true],
        ['CreateCollectionDto', CreateCollectionDto, true],
        ['CreateTagDto', CreateTagDto, true],
        ['UpdateCategoryDto', UpdateCategoryDto, false],
        ['UpdateCollectionDto', UpdateCollectionDto, false],
        ['UpdateTagDto', UpdateTagDto, false],
    ])('%s says whether it needs a name', (_name, dto, isRequired) => {
        // A field nothing is said about counts as required in the document.
        const { required = true } = describedField(dto, 'name');
        expect(required).toBe(isRequired);
    });

    it.each<[string, Dto]>([
        ['CreateCategoryDto', CreateCategoryDto],
        ['UpdateCategoryDto', UpdateCategoryDto],
        ['CreateCollectionDto', CreateCollectionDto],
        ['UpdateCollectionDto', UpdateCollectionDto],
    ])('%s takes a number or null as priority', (_name, dto) => {
        expect(describedField(dto, 'priority')).toMatchObject({ type: Number, nullable: true });
    });
});
