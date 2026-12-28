/** What a reader finds in a file, in reading order. The extractor turns it into Markdown. */
export type DocumentPart =
    | { readonly kind: 'heading'; readonly level: number; readonly text: string }
    | { readonly kind: 'paragraph'; readonly text: string }
    | { readonly kind: 'item'; readonly depth: number; readonly text: string }
    | {
          readonly kind: 'table';
          readonly rows: readonly string[][];
          /** Rows with text in the file, also those that were left out. */
          readonly rowCount: number;
      };
