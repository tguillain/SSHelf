import type { BackendMessage } from '../i18n/backendMessage';
import type { Messages } from '../i18n/types';

type AuthHelpMessages = Messages['terminal']['authHelp'];

export const authFailureHints = (message: BackendMessage, help: AuthHelpMessages): string[] => {
  if (message.key !== 'keyRejected' && message.key !== 'agentKeysRejected') {
    return [];
  }
  const lowercaseUser = message.user.toLowerCase();
  const userHint =
    lowercaseUser === message.user ? help.username(message.user) : help.usernameCase(message.user, lowercaseUser);
  if (message.key === 'keyRejected') {
    return [userHint, help.authorizedKey(message.keyName, message.user), help.otherKey];
  }
  return [userHint, help.authorizedKeyAgent(message.user), help.agentEmpty];
};
