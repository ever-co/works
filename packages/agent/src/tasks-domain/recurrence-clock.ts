import { Frequency } from 'rrule';
import { type RuleOptions, isEmpty, isListed } from './recurrence-calendar';

const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_DAY = 1_440;
const SECONDS_PER_DAY = 86_400;

/** Where the clock stops: so many days after the one it was set on, at this second of the day. */
export interface ClockStop {
    days: number;
    second: number;
}

/**
 * Tasks feature: the clock of an hourly, minutely or secondly repeat rule.
 *
 * It moves the way the `rrule` package moves it: INTERVAL is added until the
 * hour, the minute and the second are ones the rule lists. A clock that has
 * been at every time it can reach has no further stop: with a carry it lands
 * at a listed hour and minute, so those are few.
 */
export class RuleClock {
    private days = 0;
    private hour: number;
    private minute: number;
    private second: number;
    private readonly minuteTries: number;
    private readonly secondTries: number;

    constructor(
        private readonly options: RuleOptions,
        secondOfDay: number,
    ) {
        this.hour = Math.floor(secondOfDay / 3600);
        this.minute = Math.floor(secondOfDay / 60) % 60;
        this.second = secondOfDay % 60;
        const hours = countListed(options.byhour, HOURS_PER_DAY);
        const minutes = countListed(options.byminute, MINUTES_PER_HOUR);
        this.minuteTries = MINUTES_PER_HOUR * (hours + 1);
        this.secondTries = SECONDS_PER_MINUTE * (hours * minutes + 1);
    }

    nextStop(): ClockStop | null {
        const isStopped = this.advance();
        if (!isStopped) {
            return null;
        }
        return { days: this.days, second: this.secondOfDay() };
    }

    /** The next stop counted from the last INTERVAL that ends today, so it is on a later day. */
    nextStopAfterToday(): ClockStop | null {
        const { freq, interval } = this.options;
        if (freq === Frequency.HOURLY) {
            this.hour += wholeSteps(HOURS_PER_DAY - 1 - this.hour, interval);
        } else if (freq === Frequency.MINUTELY) {
            const minuteOfDay = this.hour * 60 + this.minute;
            this.minute += wholeSteps(MINUTES_PER_DAY - 1 - minuteOfDay, interval);
        } else {
            this.second += wholeSteps(SECONDS_PER_DAY - 1 - this.secondOfDay(), interval);
        }
        return this.nextStop();
    }

    private advance(): boolean {
        const { freq, interval } = this.options;
        if (freq === Frequency.HOURLY) {
            return this.addHours(interval);
        }
        if (freq === Frequency.MINUTELY) {
            return this.addMinutes(interval);
        }
        return this.addSeconds(interval);
    }

    private addHours(hours: number): boolean {
        for (let tries = 0; tries < HOURS_PER_DAY; tries += 1) {
            const hour = this.hour + hours;
            this.days += Math.floor(hour / HOURS_PER_DAY);
            this.hour = hour % HOURS_PER_DAY;
            if (isListed(this.options.byhour, this.hour)) {
                return true;
            }
        }
        return false;
    }

    private addMinutes(minutes: number): boolean {
        for (let tries = 0; tries < this.minuteTries; tries += 1) {
            const minute = this.minute + minutes;
            const hours = Math.floor(minute / 60);
            this.minute = minute % 60;
            if (hours > 0 && !this.addHours(hours)) {
                return false;
            }
            if (this.isAtListedMinute()) {
                return true;
            }
        }
        return false;
    }

    private addSeconds(seconds: number): boolean {
        for (let tries = 0; tries < this.secondTries; tries += 1) {
            const second = this.second + seconds;
            const minutes = Math.floor(second / 60);
            this.second = second % 60;
            if (minutes > 0 && !this.addMinutes(minutes)) {
                return false;
            }
            if (this.isAtListedMinute() && isListed(this.options.bysecond, this.second)) {
                return true;
            }
        }
        return false;
    }

    private isAtListedMinute(): boolean {
        const { byhour, byminute } = this.options;
        return isListed(byhour, this.hour) && isListed(byminute, this.minute);
    }

    private secondOfDay(): number {
        return (this.hour * 60 + this.minute) * 60 + this.second;
    }
}

function countListed(list: number[] | null | undefined, all: number): number {
    if (isEmpty(list)) {
        return all;
    }
    return list.length;
}

/** The part of `length` that whole steps fill. */
function wholeSteps(length: number, step: number): number {
    return Math.floor(length / step) * step;
}
