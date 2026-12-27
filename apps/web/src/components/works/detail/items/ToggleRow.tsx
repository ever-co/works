'use client';

import { Switch } from '@/components/ui/switch';

type ToggleRowProps = {
    label: string;
    description: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
};

/** A switch of an item dialog with its name and what it does. */
export const ToggleRow = ({ label, description, checked, onChange }: ToggleRowProps) => (
    <div className="flex items-center justify-between">
        <div>
            <p className="text-sm font-medium text-text dark:text-text-dark">{label}</p>
            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                {description}
            </p>
        </div>
        <Switch checked={checked} onChange={onChange} />
    </div>
);
