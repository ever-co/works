'use client';

import {
    useEffect,
    useId,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
    type MouseEvent as ReactMouseEvent,
    type ReactNode,
    type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { CheckIcon, ChevronDownIcon, SearchIcon } from 'lucide-react';
import { useAnchoredPlace } from '@/lib/hooks/use-anchored-place';
import { useLatestRef } from '@/lib/hooks/use-latest-ref';
import { useServerSearch, type ServerSearchState } from '@/lib/hooks/use-server-search';
import { directionOfText } from '@/lib/utils/bidi';
import { cn } from '@/lib/utils/cn';

/** The shortest limit the list routes set on a search text. */
const LONGEST_SEARCH = 80;

export interface ServerSearchOption {
    readonly value: string;
    readonly label: string;
    /** Key into `iconMap`. */
    readonly iconKey?: string;
}

export interface ServerSearchPage {
    readonly options: readonly ServerSearchOption[];
    /** The server has more than these. */
    readonly hasMore: boolean;
}

type Size = 'xs' | 'sm' | 'default';

export interface ServerSearchSelectProps {
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    /** What the list holds until something is typed. */
    readonly firstPage: ServerSearchPage;
    /** Asks the server for the entries that match; rejects when it got no answer. */
    readonly search: (text: string) => Promise<ServerSearchPage>;
    /** Reads a chosen entry that is outside the first page, so its name can be shown. */
    readonly findChosen: (value: string) => Promise<ServerSearchOption | null>;
    /** The entry that clears the choice. */
    readonly noneOption: ServerSearchOption;
    /** The icon of a chosen entry nothing is known about yet. */
    readonly unknownIconKey?: string;
    readonly iconMap: Record<string, ReactNode>;
    readonly disabled?: boolean;
    readonly size?: Size;
    readonly testId?: string;
    /** Lands on the trigger button so a `<label htmlFor>` can address it. */
    readonly id?: string;
}

/**
 * The choice among more entries than one page holds: a search field on top of the list asks the
 * server while the person types. It looks like `Select`, which stays the right control for a list
 * that is there as a whole. `SearchableSelect` filters a list it already has.
 */
export function ServerSearchSelect({
    value,
    onValueChange,
    firstPage,
    search,
    findChosen,
    noneOption,
    unknownIconKey,
    iconMap,
    disabled = false,
    size = 'default',
    testId,
    id,
}: ServerSearchSelectProps) {
    const [isOpen, setIsOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const { style, place } = useAnchoredPlace(triggerRef, isOpen);
    const { chosen, remember } = useChosenOption({
        value,
        options: firstPage.options,
        findChosen,
        unknownIconKey,
    });

    const toggle = () => {
        place();
        setIsOpen((open) => !open);
    };

    const closeToTrigger = () => {
        setIsOpen(false);
        triggerRef.current?.focus();
    };

    const pick = (option: ServerSearchOption) => {
        remember(option);
        onValueChange(option.value);
        closeToTrigger();
    };

    return (
        <div className="relative w-full">
            <PickerTrigger
                triggerRef={triggerRef}
                id={id}
                testId={testId}
                size={size}
                disabled={disabled}
                isOpen={isOpen}
                shown={chosen ?? noneOption}
                iconMap={iconMap}
                onClick={toggle}
            />
            {isOpen &&
                style &&
                createPortal(
                    <PickerPanel
                        triggerRef={triggerRef}
                        style={style}
                        value={value}
                        size={size}
                        chosen={chosen}
                        noneOption={noneOption}
                        firstPage={firstPage}
                        search={search}
                        iconMap={iconMap}
                        testId={testId}
                        onPick={pick}
                        onClose={closeToTrigger}
                        onLeave={() => setIsOpen(false)}
                    />,
                    document.body,
                )}
        </div>
    );
}

interface ChosenOptionInput {
    readonly value: string;
    readonly options: readonly ServerSearchOption[];
    readonly findChosen: (value: string) => Promise<ServerSearchOption | null>;
    readonly unknownIconKey?: string;
}

/** The chosen entry with its name, wherever it is: on the first page, in a search, or only on the server. */
function useChosenOption({ value, options, findChosen, unknownIconKey }: ChosenOptionInput) {
    const [remembered, setRemembered] = useState<ServerSearchOption | null>(null);
    const latestFind = useLatestRef(findChosen);
    const isOfValue = (option: ServerSearchOption | null) => option?.value === value;
    const known = [...options, remembered].find(isOfValue);
    const needsName = value !== '' && known === undefined;

    useEffect(() => {
        if (!needsName) return;
        let isStale = false;
        const readName = async () => {
            const option = await latestFind.current(value).catch(() => null);
            if (option && !isStale) setRemembered(option);
        };
        void readName();
        return () => {
            isStale = true;
        };
    }, [needsName, value, latestFind]);

    let chosen = known ?? null;
    if (needsName) {
        chosen = { value, label: `${value.slice(0, 8)}…`, iconKey: unknownIconKey };
    }
    return { chosen, remember: setRemembered };
}

interface PickerTriggerProps {
    readonly triggerRef: RefObject<HTMLButtonElement | null>;
    readonly id?: string;
    readonly testId?: string;
    readonly size: Size;
    readonly disabled: boolean;
    readonly isOpen: boolean;
    readonly shown: ServerSearchOption;
    readonly iconMap: Record<string, ReactNode>;
    readonly onClick: () => void;
}

const TRIGGER_SIZE: Record<Size, string> = {
    xs: 'h-8 px-2 text-xs',
    sm: 'h-8 px-2 text-sm',
    default: 'h-9 px-3 py-2 text-sm',
};

/** The closed field, with the look of `Select`. */
function PickerTrigger({
    triggerRef,
    id,
    testId,
    size,
    disabled,
    isOpen,
    shown,
    iconMap,
    onClick,
}: PickerTriggerProps) {
    return (
        <button
            ref={triggerRef}
            id={id}
            type="button"
            disabled={disabled}
            data-testid={testId}
            onClick={onClick}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            className={cn(
                'w-full flex items-center justify-between rounded-lg border',
                TRIGGER_SIZE[size],
                'transition-colors outline-none text-start cursor-pointer',
                'bg-card dark:bg-card-primary-dark',
                'border-border dark:border-border-secondary-dark',
                'hover:border-border-secondary dark:hover:border-white/40',
                'focus-visible:ring-2 focus-visible:ring-primary/30 dark:focus-visible:ring-white/20 focus-visible:border-border-secondary dark:focus-visible:border-white',
                'disabled:cursor-not-allowed disabled:opacity-50',
                isOpen &&
                    'border-border-secondary dark:border-white/20 ring-1 ring-primary/20 dark:ring-white/10',
            )}
        >
            <span className="flex min-w-0 items-center gap-1.5">
                <OptionIcon option={shown} iconMap={iconMap} />
                <span
                    dir={directionOfText(shown.label)}
                    className="truncate leading-normal text-text dark:text-text-dark"
                >
                    {shown.label}
                </span>
            </span>
            <ChevronDownIcon
                className={cn(
                    'ms-2 size-4 shrink-0 opacity-50',
                    'text-text-muted dark:text-text-muted-dark',
                    'transition-transform duration-200',
                    isOpen && 'rotate-180',
                )}
            />
        </button>
    );
}

interface PickerPanelProps {
    readonly triggerRef: RefObject<HTMLButtonElement | null>;
    readonly style: CSSProperties;
    readonly value: string;
    readonly size: Size;
    readonly chosen: ServerSearchOption | null;
    readonly noneOption: ServerSearchOption;
    readonly firstPage: ServerSearchPage;
    readonly search: (text: string) => Promise<ServerSearchPage>;
    readonly iconMap: Record<string, ReactNode>;
    readonly testId?: string;
    readonly onPick: (option: ServerSearchOption) => void;
    /** Closes and gives the focus back to the field. */
    readonly onClose: () => void;
    /** Closes because the person went on to something else. */
    readonly onLeave: () => void;
}

/** The open list. It is mounted anew with every opening, so each one starts without a search. */
function PickerPanel({
    triggerRef,
    style,
    value,
    size,
    chosen,
    noneOption,
    firstPage,
    search,
    iconMap,
    testId,
    onPick,
    onClose,
    onLeave,
}: PickerPanelProps) {
    const t = useTranslations('common.searchPicker');
    const panelRef = useRef<HTMLDivElement>(null);
    const listId = useId();
    const { text, setText, state, searchAgain } = useServerSearch(search);
    const unfiltered = optionsBeforeSearch(firstPage, noneOption, chosen);
    const options = optionsToShow(state, unfiltered);
    const chosenIndex = unfiltered.findIndex((option) => option.value === value);
    const [activeIndex, setActiveIndex] = useState(chosenIndex);
    const activeOption = options[activeIndex];

    useClickOutside([triggerRef, panelRef], onLeave);

    const changeText = (next: string) => {
        setText(next);
        if (next.trim() === '') {
            // Enter then keeps the choice. The first row is "none" and would clear it.
            setActiveIndex(chosenIndex);
            return;
        }
        setActiveIndex(0);
    };

    const moveBy = (step: number) => {
        const last = options.length - 1;
        setActiveIndex((index) => Math.max(0, Math.min(index + step, last)));
    };

    const confirm = () => {
        if (state.status === 'failed') {
            searchAgain();
            return;
        }
        if (activeOption) onPick(activeOption);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                moveBy(1);
                break;
            case 'ArrowUp':
                event.preventDefault();
                moveBy(-1);
                break;
            case 'Enter':
                event.preventDefault();
                confirm();
                break;
            case 'Escape':
                // Inside a dialog the same key would also close the dialog with everything typed in it.
                event.preventDefault();
                onClose();
                break;
            case 'Tab':
                // From the field, the browser then moves on to the next control of the form.
                onClose();
                break;
            default:
                break;
        }
    };

    return (
        <div
            ref={panelRef}
            style={style}
            data-testid={partId(testId, 'panel')}
            onMouseDown={keepFocusInSearchField}
            className={cn(
                'fixed z-[9999] flex flex-col overflow-hidden rounded-lg border shadow-sm',
                'bg-white dark:bg-surface-dark',
                'border-card-border dark:border-border-secondary-dark',
            )}
        >
            <div className="relative shrink-0 border-b border-card-border p-2 dark:border-border-secondary-dark">
                <SearchIcon
                    aria-hidden="true"
                    className="pointer-events-none absolute start-4 top-1/2 size-3.5 -translate-y-1/2 text-text-muted dark:text-text-muted-dark"
                />
                <input
                    autoFocus
                    type="text"
                    role="combobox"
                    aria-expanded
                    aria-autocomplete="list"
                    aria-controls={listId}
                    aria-activedescendant={activeOption && optionId(listId, activeOption.value)}
                    aria-label={t('searchByName')}
                    placeholder={t('searchByName')}
                    autoComplete="off"
                    maxLength={LONGEST_SEARCH}
                    value={text}
                    data-testid={partId(testId, 'search')}
                    onChange={(event) => changeText(event.target.value)}
                    onKeyDown={handleKeyDown}
                    className={cn(
                        'w-full rounded-md border py-1.5 pe-2 ps-7 text-sm outline-none',
                        'border-border bg-surface-secondary text-text',
                        'dark:border-border-dark dark:bg-surface-secondary-dark/30 dark:text-text-dark',
                        'focus-visible:ring-1 focus-visible:ring-primary/50',
                    )}
                />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
                <div id={listId} role="listbox" aria-label={t('searchByName')}>
                    {options.map((option) => (
                        <OptionRow
                            key={option.value}
                            id={optionId(listId, option.value)}
                            option={option}
                            size={size}
                            isActive={option === activeOption}
                            isChosen={option.value === value}
                            iconMap={iconMap}
                            onPick={onPick}
                        />
                    ))}
                </div>
                <PickerNote
                    state={state}
                    text={text.trim()}
                    firstPage={firstPage}
                    onSearchAgain={searchAgain}
                />
            </div>
        </div>
    );
}

function partId(testId: string | undefined, part: string): string | undefined {
    return testId && `${testId}-${part}`;
}

function optionId(listId: string, value: string): string {
    return `${listId}-${value || 'none'}`;
}

/** A click on a row or on the empty space keeps the arrows and Escape working. */
function keepFocusInSearchField(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
}

/** "None", the chosen entry when the first page lacks it, and the first page. */
function optionsBeforeSearch(
    firstPage: ServerSearchPage,
    noneOption: ServerSearchOption,
    chosen: ServerSearchOption | null,
): readonly ServerSearchOption[] {
    const listed = [noneOption, ...firstPage.options];
    const isListed = listed.some((option) => option.value === chosen?.value);
    if (chosen === null || isListed) return listed;
    return [noneOption, chosen, ...firstPage.options];
}

function optionsToShow(
    state: ServerSearchState<ServerSearchPage>,
    unfiltered: readonly ServerSearchOption[],
): readonly ServerSearchOption[] {
    if (state.status === 'idle') return unfiltered;
    if (state.status === 'found') return state.page.options;
    return [];
}

function useClickOutside(refs: readonly RefObject<HTMLElement | null>[], onOutside: () => void) {
    const latest = useLatestRef({ refs, onOutside });
    useEffect(() => {
        const handleMouseDown = (event: MouseEvent) => {
            const target = event.target as Node;
            const isInside = latest.current.refs.some((ref) => ref.current?.contains(target));
            if (!isInside) latest.current.onOutside();
        };
        document.addEventListener('mousedown', handleMouseDown, true);
        return () => document.removeEventListener('mousedown', handleMouseDown, true);
    }, [latest]);
}

function shownPage(
    state: ServerSearchState<ServerSearchPage>,
    firstPage: ServerSearchPage,
): ServerSearchPage {
    if (state.status === 'found') return state.page;
    return firstPage;
}

interface PickerNoteProps {
    readonly state: ServerSearchState<ServerSearchPage>;
    readonly text: string;
    readonly firstPage: ServerSearchPage;
    readonly onSearchAgain: () => void;
}

/** What the rows alone don't say: that a search runs, found nothing, failed, or that there are more. */
function PickerNote({ state, text, firstPage, onSearchAgain }: PickerNoteProps) {
    const t = useTranslations('common.searchPicker');
    const tUi = useTranslations('common.ui');

    if (state.status === 'failed') {
        return (
            <div role="alert" className="px-3 py-2 text-xs text-danger">
                <p>{t('failed')}</p>
                <button
                    type="button"
                    onClick={onSearchAgain}
                    className="mt-1 cursor-pointer font-medium underline underline-offset-2"
                >
                    {t('tryAgain')}
                </button>
            </div>
        );
    }

    const page = shownPage(state, firstPage);
    const count = page.options.length;
    let note = '';
    if (state.status === 'searching') {
        note = t('searching');
    } else if (state.status === 'found' && count === 0) {
        note = tUi('noMatches', { query: text });
    } else if (page.hasMore && count > 0) {
        note = t('onlyFirst', { count });
    }

    return (
        <p
            role="status"
            className={cn(
                'text-xs text-text-muted dark:text-text-muted-dark',
                note !== '' && 'px-3 py-2',
            )}
        >
            {note}
        </p>
    );
}

interface OptionRowProps {
    readonly id: string;
    readonly option: ServerSearchOption;
    readonly size: Size;
    readonly isActive: boolean;
    readonly isChosen: boolean;
    readonly iconMap: Record<string, ReactNode>;
    readonly onPick: (option: ServerSearchOption) => void;
}

const ROW_SIZE: Record<Size, string> = {
    xs: 'px-2 py-1 text-xs',
    sm: 'px-2 py-1.5 text-sm',
    default: 'px-3 py-2 text-sm',
};

function OptionRow({ id, option, size, isActive, isChosen, iconMap, onPick }: OptionRowProps) {
    const rowRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (isActive) rowRef.current?.scrollIntoView?.({ block: 'nearest' });
    }, [isActive]);

    return (
        <div
            ref={rowRef}
            id={id}
            role="option"
            aria-selected={isChosen}
            data-value={option.value}
            data-active={isActive || undefined}
            onClick={() => onPick(option)}
            className={cn(
                'mx-1 my-px flex cursor-pointer select-none items-center gap-2 rounded-sm transition-colors',
                'text-text dark:text-text-dark',
                'hover:bg-surface-secondary dark:hover:bg-white/4',
                ROW_SIZE[size],
                isActive && 'bg-surface-secondary dark:bg-white/10',
                isChosen && 'font-medium',
            )}
        >
            <OptionIcon option={option} iconMap={iconMap} />
            <span dir={directionOfText(option.label)} className="min-w-0 flex-1 break-words">
                {option.label}
            </span>
            {isChosen && <CheckIcon className="size-4 shrink-0 text-gray-800 dark:text-gray-100" />}
        </div>
    );
}

function OptionIcon({
    option,
    iconMap,
}: {
    readonly option: ServerSearchOption;
    readonly iconMap: Record<string, ReactNode>;
}) {
    const icon = option.iconKey && iconMap[option.iconKey];
    if (!icon) return null;
    return (
        <span aria-hidden="true" className="flex shrink-0 items-center">
            {icon}
        </span>
    );
}
