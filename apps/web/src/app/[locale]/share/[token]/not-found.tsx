import { SharedViewNotActive } from '@/components/share/SharedViewNotActive';
import { notActiveMetadata } from './not-active-metadata';

export const generateMetadata = notActiveMetadata;

export default function SharedViewNotFound() {
    return <SharedViewNotActive />;
}
