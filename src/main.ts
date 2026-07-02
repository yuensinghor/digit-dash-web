import './game';
import { capturePendingInviteFromUrl } from './lib/identity';

// Capture ?ref=CODE from a squad invite link before anything else runs
capturePendingInviteFromUrl();
