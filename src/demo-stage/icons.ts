// The Phosphor duotone icons the scene uses, the same set and weight as the app's sprite (src/web/icons.tsx).
import arrowCounterClockwise from '@phosphor-icons/core/assets/duotone/arrow-counter-clockwise-duotone.svg?raw';
import calendarDots from '@phosphor-icons/core/assets/duotone/calendar-dots-duotone.svg?raw';
import chartBar from '@phosphor-icons/core/assets/duotone/chart-bar-duotone.svg?raw';
import checkCircle from '@phosphor-icons/core/assets/duotone/check-circle-duotone.svg?raw';
import flask from '@phosphor-icons/core/assets/duotone/flask-duotone.svg?raw';
import gearSix from '@phosphor-icons/core/assets/duotone/gear-six-duotone.svg?raw';
import pauseCircle from '@phosphor-icons/core/assets/duotone/pause-circle-duotone.svg?raw';
import pulse from '@phosphor-icons/core/assets/duotone/pulse-duotone.svg?raw';
import warningCircle from '@phosphor-icons/core/assets/duotone/warning-circle-duotone.svg?raw';
import hourglassMedium from '@phosphor-icons/core/assets/duotone/hourglass-medium-duotone.svg?raw';
import robot from '@phosphor-icons/core/assets/duotone/robot-duotone.svg?raw';
import ticket from '@phosphor-icons/core/assets/duotone/ticket-duotone.svg?raw';
import shoppingBag from '@phosphor-icons/core/assets/duotone/shopping-bag-duotone.svg?raw';
import envelopeSimple from '@phosphor-icons/core/assets/duotone/envelope-simple-duotone.svg?raw';
import packageIcon from '@phosphor-icons/core/assets/duotone/package-duotone.svg?raw';

export const ICONS = {
  'arrow-counter-clockwise': arrowCounterClockwise,
  'calendar-dots': calendarDots,
  'chart-bar': chartBar,
  'check-circle': checkCircle,
  flask,
  'gear-six': gearSix,
  'pause-circle': pauseCircle,
  pulse,
  'warning-circle': warningCircle,
  'hourglass-medium': hourglassMedium,
  robot,
  ticket,
  'shopping-bag': shoppingBag,
  'envelope-simple': envelopeSimple,
  package: packageIcon,
};
export type IconName = keyof typeof ICONS;
