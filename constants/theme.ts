/**
 * Ambient / Liquid Glass UI Theme
 * Supports both dark and light modes with teal/cyan accents
 */


// ============================================
// COLOR CONSTANTS
// ============================================

// Primary accents
export const ACCENT_TEAL = '#2DD4BF';
const ACCENT_GREEN = '#005E44';

// Status colors
const SUCCESS_LIGHT = '#005E44';
const ERROR_COLOR = '#990000';

// Dark mode backgrounds
const BG_DARK = '#05080e';
export const BG_ICON_DARK = 'rgba(255, 255, 255, 0.08)';

// Light mode backgrounds
const BG_LIGHT = '#F1F5F9';
const BG_CARD_LIGHT = '#FFFFFF';
export const BG_ICON_LIGHT = 'rgba(34, 197, 94, 0.1)';

// Borders
const BORDER_DARK = 'rgba(255, 255, 255, 0.08)';
const BORDER_LIGHT = '#E5E5E5';
export const BORDER_ACCENT_DARK = 'rgba(255, 255, 255, 0.12)';
export const BORDER_ACCENT_LIGHT = 'rgba(34, 197, 94, 0.3)';

// Text colors
const TEXT_LIGHT = '#1A1A1A';
const TEXT_SECONDARY_LIGHT = '#6B7280';

// Button backgrounds
export const BTN_DISABLED_DARK = ['#1A1A24', '#12121A'] as const;
export const BTN_DISABLED_LIGHT = ['#E5E5E5', '#D4D4D4'] as const;

export const Colors = {
  light: {
    text: '#1A1A1A',
    textSecondary: '#374151',
    background: BG_LIGHT,
    tint: ACCENT_GREEN,
    icon: '#6B7280',
    // Android tab bar: selected-tab pill and its tap ripple
    tabIndicator: 'rgba(0, 94, 68, 0.12)',
    tabRipple: 'rgba(0, 94, 68, 0.08)',
    // Extended palette
    accent: ACCENT_GREEN,
    card: BG_CARD_LIGHT,
    cardGlass: '#FFFFFF',
    border: BORDER_LIGHT,
    success: '#005E44',
    error: '#990000',
    // Additional light mode colors
    inputBackground: '#FFFFFF',
    inputBorder: '#E5E5E5',
    modalBackground: '#F5F5F5',
    sheetBackdrop: 'rgba(0, 0, 0, 0.48)',
    sheetHandle: 'rgba(128, 128, 128, 0.5)',
    infoSurface: 'rgba(34, 197, 94, 0.1)',
  },
  dark: {
    text: '#f8fafc',
    textSecondary: '#9ba6b8',
    background: '#05080e',
    tint: '#10b981',
    icon: '#64748b',
    // Android tab bar: selected-tab pill and its tap ripple
    tabIndicator: 'rgba(16, 185, 129, 0.22)',
    tabRipple: 'rgba(16, 185, 129, 0.16)',
    // Extended palette
    accent: '#10b981',
    card: '#000000',
    cardGlass: 'rgba(15, 23, 42, 0.6)',
    border: 'rgba(255, 255, 255, 0.08)',
    success: '#10b981',
    error: '#ffb4ab',
    // Additional dark mode colors
    inputBackground: '#000000',
    inputBorder: 'rgba(255, 255, 255, 0.08)',
    modalBackground: '#05080e',
    sheetBackdrop: 'rgba(0, 0, 0, 0.64)',
    sheetHandle: 'rgba(255, 255, 255, 0.3)',
    infoSurface: '#000000',
  },
};

export const InvitationsTheme = {
  light: {
    icon: ACCENT_GREEN,
    pendingSurface: 'rgba(245, 158, 11, 0.12)',
    pendingBorder: 'rgba(245, 158, 11, 0.3)',
    pendingText: '#D97706',
    danger: '#DC2626',
    dangerSurface: 'rgba(239, 68, 68, 0.1)',
    dangerBorder: 'rgba(239, 68, 68, 0.3)',
    divider: BORDER_LIGHT,
  },
  dark: {
    icon: ACCENT_TEAL,
    pendingSurface: 'rgba(245, 158, 11, 0.2)',
    pendingBorder: 'rgba(245, 158, 11, 0.4)',
    pendingText: '#FBBF24',
    danger: '#EF4444',
    dangerSurface: 'rgba(239, 68, 68, 0.2)',
    dangerBorder: 'rgba(239, 68, 68, 0.4)',
    divider: BORDER_DARK,
  },
};

export const ExpenseDetailTheme = {
  light: {
    avatarSurface: 'rgba(34, 197, 94, 0.12)',
    danger: ERROR_COLOR,
    dangerSurface: 'rgba(239, 68, 68, 0.1)',
    dangerBorder: 'rgba(239, 68, 68, 0.22)',
    warning: '#F59E0B',
  },
  dark: {
    avatarSurface: '#162032',
    danger: '#ffb4ab',
    dangerSurface: '#93000a',
    dangerBorder: 'rgba(239, 68, 68, 0.3)',
    warning: '#F59E0B',
  },
};

export const FriendsTheme = {
  light: {
    actionSurface: BG_ICON_LIGHT,
    actionBorder: BORDER_ACCENT_LIGHT,
    actionIcon: ACCENT_GREEN,
    settledSurface: 'rgba(107, 114, 128, 0.06)',
    cardSurface: BG_CARD_LIGHT,
    cardBorder: BORDER_LIGHT,
    avatarSurface: 'rgba(34, 197, 94, 0.12)',
    branch: ACCENT_GREEN,
  },
  dark: {
    actionSurface: '#000000',
    actionBorder: 'rgba(255, 255, 255, 0.08)',
    actionIcon: '#10b981',
    settledSurface: '#000000',
    cardSurface: '#000000',
    cardBorder: 'rgba(255, 255, 255, 0.08)',
    avatarSurface: '#064e3b',
    branch: '#10b981',
  },
};

export const FriendDetailTheme = {
  light: {
    actionSurface: BG_ICON_LIGHT,
    actionBorder: BORDER_ACCENT_LIGHT,
    actionIcon: ACCENT_GREEN,
    warningSurface: 'rgba(251, 191, 36, 0.15)',
    warning: '#F59E0B',
    dangerSurface: 'rgba(239, 68, 68, 0.12)',
    dangerBorder: 'rgba(239, 68, 68, 0.28)',
    danger: ERROR_COLOR,
    surface: BG_CARD_LIGHT,
    surfaceBorder: BORDER_LIGHT,
    mutedSurface: 'rgba(250, 250, 250, 0.96)',
    avatarSurface: 'rgba(34, 197, 94, 0.12)',
    positive: SUCCESS_LIGHT,
    positiveSurface: 'rgba(34, 197, 94, 0.1)',
    negative: ERROR_COLOR,
    negativeSurface: 'rgba(239, 68, 68, 0.1)',
    dialogSecondarySurface: '#F3F4F6',
    dialogSecondaryBorder: 'transparent',
  },
  dark: {
    actionSurface: 'rgba(0, 0, 0, 0.6)',
    actionBorder: 'rgba(255, 255, 255, 0.08)',
    actionIcon: '#10b981',
    warningSurface: 'rgba(245, 158, 11, 0.15)',
    warning: '#F59E0B',
    dangerSurface: 'rgba(136, 29, 36, 0.2)',
    dangerBorder: 'rgba(239, 68, 68, 0.3)',
    danger: '#ffb3b0',
    surface: '#000000',
    surfaceBorder: 'rgba(255, 255, 255, 0.08)',
    mutedSurface: '#000000',
    avatarSurface: '#2d3449',
    positive: '#45dfa4',
    positiveSurface: 'rgba(0, 185, 130, 0.1)',
    negative: '#ffb3b0',
    negativeSurface: 'rgba(136, 29, 36, 0.2)',
    dialogSecondarySurface: '#1E293B',
    dialogSecondaryBorder: 'transparent',
  },
};

export const SettleTheme = {
  light: {
    heroBackground: '#FFFFFF',
    heroBorder: 'rgba(191, 201, 195, 0.3)',
    pillBackground: '#D5E2DB',
    buttonBackground: '#003527',
    buttonText: '#ffffff',
    accentText: '#064E3B',
    cardBackground: '#FFFFFF',
    receiptPaper: '#FFFCF5',
    receiptShadow: '#253C32',
    cardBorder: 'rgba(191, 201, 195, 0.35)',
    selectedCardBackground: '#E7F6F1',
    selectedCardBorder: 'rgba(0, 94, 68, 0.35)',
    avatarSelectedBackground: '#95D3BA',
    avatarUnselectedBackground: 'rgba(0, 0, 0, 0.05)',
    avatarText: '#0B513D',
    positiveText: '#005E44',
    negativeText: '#A83639',
    unselectedBorder: '#707974',
    textPrimary: TEXT_LIGHT,
    textSecondary: TEXT_SECONDARY_LIGHT,
    background: BG_LIGHT,
  },
  dark: {
    heroBackground: '#000000',
    heroBorder: 'rgba(255, 255, 255, 0.08)',
    pillBackground: 'rgba(255, 255, 255, 0.15)',
    buttonBackground: '#4edea3',
    buttonText: '#003824',
    accentText: '#10b981',
    cardBackground: '#000000',
    receiptPaper: '#14231F',
    receiptShadow: '#000000',
    cardBorder: 'rgba(255, 255, 255, 0.08)',
    selectedCardBackground: '#123C3A',
    selectedCardBorder: 'rgba(78, 222, 163, 0.5)',
    avatarSelectedBackground: '#4edea3',
    avatarUnselectedBackground: '#000000',
    avatarText: '#005236',
    background: '#05080e',
    textPrimary: '#dae2fd',
    textSecondary: '#bbcabf',
    positiveText: '#2DD4BF',
    negativeText: '#F87171',
    unselectedBorder: 'rgba(255, 255, 255, 0.3)',
  },
};

export const RecurringTheme = {
  light: {
    buttonBackground: 'rgba(0, 0, 0, 0.04)',
    buttonBorder: BORDER_LIGHT,
    badgeBackground: 'rgba(0, 0, 0, 0.04)',
    paused: '#d97706',
    pausedText: '#b45309',
    pausedBannerBackground: 'rgba(217, 119, 6, 0.08)',
    pausedBannerBorder: 'rgba(217, 119, 6, 0.2)',
    secondaryActionBackground: 'rgba(0, 0, 0, 0.06)',
    noticeBackground: 'rgba(0, 94, 68, 0.08)',
    noticeBorder: 'rgba(0, 94, 68, 0.24)',
    noticeText: '#005E44',
    cardBackground: '#FFFFFF',
    cardBorder: 'rgba(0, 94, 68, 0.18)',
    iconBackground: '#E7F6F1',
    iconColor: '#005E44',
    badgeActiveText: '#005E44',
    badgeActiveBackground: '#E7F6F1',
    rowMutedBackground: 'rgba(0, 0, 0, 0.02)',
    participantNoticeBackground: 'rgba(0, 0, 0, 0.03)',
    dangerButtonBackground: '#dc2626',
    dangerButtonText: '#ffffff',
  },
  dark: {
    buttonBackground: 'rgba(255, 255, 255, 0.06)',
    buttonBorder: BORDER_DARK,
    badgeBackground: 'rgba(255, 255, 255, 0.06)',
    paused: '#fbbf24',
    pausedText: '#fbbf24',
    pausedBannerBackground: 'rgba(251, 191, 36, 0.12)',
    pausedBannerBorder: 'rgba(251, 191, 36, 0.3)',
    secondaryActionBackground: 'rgba(255, 255, 255, 0.08)',
    noticeBackground: 'rgba(16, 185, 129, 0.1)',
    noticeBorder: 'rgba(78, 222, 163, 0.32)',
    noticeText: '#4EDEA3',
    cardBackground: '#0B1118',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    iconBackground: 'rgba(78, 222, 163, 0.16)',
    iconColor: '#4EDEA3',
    badgeActiveText: '#4EDEA3',
    badgeActiveBackground: 'rgba(78, 222, 163, 0.16)',
    rowMutedBackground: 'rgba(255, 255, 255, 0.02)',
    participantNoticeBackground: 'rgba(255, 255, 255, 0.04)',
    dangerButtonBackground: '#b91c1c',
    dangerButtonText: '#ffffff',
  },
};

/** Grouped settings lists and shared controls such as the segmented control. */
export const SettingsTheme = {
  light: {
    screenBackground: BG_LIGHT,
    groupSurface: BG_CARD_LIGHT,
    divider: BORDER_LIGHT,
    sectionLabel: TEXT_SECONDARY_LIGHT,
    rowTitle: TEXT_LIGHT,
    rowValue: TEXT_SECONDARY_LIGHT,
    rowIconSurface: 'rgba(34, 197, 94, 0.08)',
    rowIcon: ACCENT_GREEN,
    chevron: TEXT_SECONDARY_LIGHT,
    badge: ACCENT_GREEN,
    badgeText: '#FFFFFF',
    switchTrackOff: '#D4D4D4',
    switchTrackOn: 'rgba(34, 197, 94, 0.4)',
    switchThumbOff: '#FFFFFF',
    switchThumbOn: ACCENT_GREEN,
    destructive: '#DC2626',
    segmentTrack: '#E8EDF3',
    segmentSelected: BG_CARD_LIGHT,
    segmentSelectedText: TEXT_LIGHT,
    segmentText: TEXT_SECONDARY_LIGHT,
    segmentShadow: '#0F172A',
    check: ACCENT_GREEN,
  },
  dark: {
    screenBackground: BG_DARK,
    groupSurface: '#0e141d',
    divider: BORDER_DARK,
    sectionLabel: '#9ba6b8',
    rowTitle: '#f8fafc',
    rowValue: '#9ba6b8',
    rowIconSurface: '#064e3b',
    rowIcon: '#10b981',
    chevron: '#64748b',
    badge: '#10b981',
    badgeText: '#003827',
    switchTrackOff: '#2a3441',
    switchTrackOn: 'rgba(16, 185, 129, 0.4)',
    switchThumbOff: '#E2E8F0',
    switchThumbOn: '#10b981',
    destructive: '#ffb4ab',
    segmentTrack: 'rgba(255, 255, 255, 0.06)',
    segmentSelected: 'rgba(255, 255, 255, 0.14)',
    segmentSelectedText: '#f8fafc',
    segmentText: '#9ba6b8',
    segmentShadow: BG_DARK,
    check: '#10b981',
  },
};

export const FeedbackTheme = {
  light: {
    sheetBackground: BG_LIGHT,
    groupSurface: BG_CARD_LIGHT,
    divider: BORDER_LIGHT,
    tileSurface: BG_CARD_LIGHT,
    tileBorder: BORDER_LIGHT,
    tileIcon: ACCENT_GREEN,
    removeBadge: 'rgba(15, 23, 42, 0.72)',
    removeBadgeIcon: '#FFFFFF',
    successSurface: BG_ICON_LIGHT,
    successIcon: ACCENT_GREEN,
    errorText: ERROR_COLOR,
  },
  dark: {
    sheetBackground: BG_DARK,
    groupSurface: '#0e141d',
    divider: BORDER_DARK,
    tileSurface: '#0e141d',
    tileBorder: BORDER_DARK,
    tileIcon: '#10b981',
    removeBadge: 'rgba(0, 0, 0, 0.72)',
    removeBadgeIcon: '#FFFFFF',
    successSurface: 'rgba(16, 185, 129, 0.15)',
    successIcon: '#10b981',
    errorText: '#ffb4ab',
  },
};

/** Activity cards: the Activity tab and the group page's activity list. */
export const ActivityCardTheme = {
  light: {
    title: Colors.light.text,
    secondary: Colors.light.textSecondary,
    chipBackground: 'rgba(0, 0, 0, 0.05)',
    tonePositive: Colors.light.success,
    toneNegative: Colors.light.error,
    automaticText: RecurringTheme.light.badgeActiveText,
    automaticBackground: RecurringTheme.light.badgeActiveBackground,
    deletedIcon: Colors.light.error,
    deletedIconBackground: 'rgba(239, 68, 68, 0.15)',
    expenseIcon: '#D97706',
    expenseIconBackground: 'rgba(245, 158, 11, 0.12)',
    settlementIcon: '#005E44',
    settlementIconBackground: 'rgba(34, 197, 94, 0.1)',
    groupIcon: '#7C3AED',
    groupIconBackground: 'rgba(124, 58, 237, 0.1)',
    cardBackground: '#ffffff',
    cardBorder: 'transparent',
    cardBorderWidth: 0,
    cardShadow: '#475569',
    cardShadowOpacity: 0.09,
    cardElevation: 1,
    divider: 'rgba(0, 0, 0, 0.06)',
    sectionLabel: Colors.light.textSecondary,
    /** Person badges on the card icon, picked by user id. Initials are at least 6:1 on their fill, and `text` doubles as the name's color in the meta line (at least 7:1 on the card), in both modes. */
    personBadges: [
      { background: '#D1FAE5', text: '#065F46' },
      { background: '#DBEAFE', text: '#1E40AF' },
      { background: '#EDE9FE', text: '#5B21B6' },
      { background: '#FEF3C7', text: '#92400E' },
      { background: '#FFE4E6', text: '#9F1239' },
      { background: '#CCFBF1', text: '#115E59' },
    ],
    groupBadgeBackground: '#005E44',
    /** The group name in the meta line. */
    groupLabel: '#005E44',
    groupBadgeIcon: '#FFFFFF',
    countBadgeBackground: '#E2E8F0',
    countBadgeText: '#334155',
  },
  dark: {
    title: Colors.dark.text,
    secondary: Colors.dark.textSecondary,
    chipBackground: 'rgba(255, 255, 255, 0.07)',
    tonePositive: Colors.dark.success,
    toneNegative: '#f87171',
    automaticText: RecurringTheme.dark.badgeActiveText,
    automaticBackground: RecurringTheme.dark.badgeActiveBackground,
    deletedIcon: Colors.dark.error,
    deletedIconBackground: 'rgba(239, 68, 68, 0.15)',
    expenseIcon: '#FBBF24',
    expenseIconBackground: 'rgba(251, 191, 36, 0.14)',
    settlementIcon: '#10b981',
    settlementIconBackground: 'rgba(16, 185, 129, 0.15)',
    groupIcon: '#A78BFA',
    groupIconBackground: 'rgba(167, 139, 250, 0.14)',
    cardBackground: '#000000',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    cardBorderWidth: 1,
    cardShadow: 'transparent',
    cardShadowOpacity: 0,
    cardElevation: 0,
    divider: 'rgba(255, 255, 255, 0.08)',
    sectionLabel: '#64748b',
    personBadges: [
      { background: '#064E3B', text: '#A7F3D0' },
      { background: '#1E3A8A', text: '#BFDBFE' },
      { background: '#4C1D95', text: '#DDD6FE' },
      { background: '#78350F', text: '#FDE68A' },
      { background: '#881337', text: '#FECDD3' },
      { background: '#134E4A', text: '#99F6E4' },
    ],
    groupBadgeBackground: '#10B981',
    groupLabel: '#34D399',
    groupBadgeIcon: '#022C22',
    countBadgeBackground: '#334155',
    countBadgeText: '#E2E8F0',
  },
};

/** Text and flat-card surface shared by friend and group list rows. */
export const SurfaceTheme = {
  light: {
    screenBackground: Colors.light.background,
    title: Colors.light.text,
    secondary: Colors.light.textSecondary,
    cardShadow: '#475569',
    cardShadowOffsetY: 2,
    cardShadowOpacity: 0.09,
    cardShadowRadius: 0,
  },
  dark: {
    screenBackground: '#050914',
    title: '#F8FAFC',
    secondary: '#94A3B8',
    cardShadow: '#64748b',
    cardShadowOffsetY: 4,
    cardShadowOpacity: 0.15,
    cardShadowRadius: 4,
  },
};

/** Group page member rows and Balances tab cards. */
export const GroupMemberTheme = {
  light: {
    avatarText: Colors.light.tint,
    roleLabel: Colors.light.text,
    balanceCardBorder: '#F1F5F9',
    balanceCardShadow: '#64748B',
    balanceCardShadowOpacity: 0.06,
    balanceAvatarSurface: '#E6F9F0',
    balanceAvatarText: '#047857',
    roleBadgeSurface: '#E5E7EB',
    roleBadgeText: '#4B5563',
    totalPositive: '#047857',
    totalNegative: '#DC2626',
    totalNeutral: '#64748B',
    chevronSurface: '#F1F5F9',
    chevronBorder: '#E2E8F0',
    chevronIcon: '#64748B',
    settledBadgeSurface: '#E6F9F0',
    settledBadgeBorder: 'transparent',
    settledBadgeText: '#047857',
  },
  dark: {
    avatarText: '#10b981',
    roleLabel: '#94A3B8',
    balanceCardBorder: 'rgba(255,255,255,0.08)',
    balanceCardShadow: '#000000',
    balanceCardShadowOpacity: 0.2,
    balanceAvatarSurface: 'rgba(16, 185, 129, 0.15)',
    balanceAvatarText: '#10B981',
    roleBadgeSurface: 'rgba(255, 255, 255, 0.08)',
    roleBadgeText: '#94A3B8',
    totalPositive: '#10B981',
    totalNegative: '#F87171',
    totalNeutral: '#94A3B8',
    chevronSurface: 'rgba(255, 255, 255, 0.06)',
    chevronBorder: 'rgba(255, 255, 255, 0.08)',
    chevronIcon: '#94A3B8',
    settledBadgeSurface: 'rgba(16, 185, 129, 0.15)',
    settledBadgeBorder: 'rgba(16, 185, 129, 0.25)',
    settledBadgeText: '#10B981',
  },
};

/** The balance summary card at the top of a group page. */
export const GroupSummaryTheme = {
  light: {
    gradientPositive: ['#F0FDF4', '#FFFFFF'] as [string, string],
    gradientNegative: ['#FFF2F4', '#FFFFFF'] as [string, string],
    gradientNeutral: ['#F9FAFB', '#FFFFFF'] as [string, string],
    headingPositive: FriendDetailTheme.light.positive,
    headingNegative: FriendDetailTheme.light.negative,
    headingNeutral: FriendDetailTheme.light.actionIcon,
    amountPositive: FriendDetailTheme.light.positive,
    amountNegative: FriendDetailTheme.light.negative,
    amountNeutral: FriendDetailTheme.light.actionIcon,
    shadow: '#475569',
    shadowOffsetY: 8,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 3,
    settleButton: '#043424',
    onSettleButton: '#ffffff',
  },
  dark: {
    gradientPositive: ['#000000', '#000000'] as [string, string],
    gradientNegative: ['#000000', '#000000'] as [string, string],
    gradientNeutral: ['#000000', '#000000'] as [string, string],
    headingPositive: '#45dfa4',
    headingNegative: '#ffb3b0',
    headingNeutral: '#94A3B8',
    amountPositive: '#4edea3',
    amountNegative: '#ffb3b0',
    amountNeutral: '#94A3B8',
    shadow: '#64748b',
    shadowOffsetY: 4,
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
    settleButton: '#10b981',
    onSettleButton: '#ffffff',
  },
};

export const Gradients = {
  dark: {
    screenBackground: ['#05080e', '#03050a', '#000000'] as [string, string, string],
    buttonPrimary: ['#2DD4BF', '#14B8A6'] as [string, string],
  },
  light: {
    screenBackground: ['#F5F5F5', '#F5F5F5', '#F5F5F5'] as [string, string, string],
    buttonPrimary: ['#22C55E', '#0F4C3A'] as [string, string],
  },
};
