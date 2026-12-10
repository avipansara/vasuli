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
const TEXT_DARK = '#f4f4f5';
const TEXT_LIGHT = '#1A1A1A';
const TEXT_SECONDARY_DARK = '#9CA3AF';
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
    tabIconDefault: '#9CA3AF',
    tabIconSelected: ACCENT_GREEN,
    // Extended palette
    accent: ACCENT_GREEN,
    accentSecondary: '#FACC15', // Yellow accent like reference
    card: BG_CARD_LIGHT,
    cardGlass: '#FFFFFF',
    border: BORDER_LIGHT,
    success: '#005E44',
    error: '#990000',
    // Additional light mode colors
    inputBackground: '#FFFFFF',
    inputBorder: '#E5E5E5',
    modalBackground: '#F5F5F5',
    headerBackground: '#F5F5F5',
    infoSurface: 'rgba(34, 197, 94, 0.1)',
  },
  dark: {
    text: '#f8fafc',
    textSecondary: '#9ba6b8',
    background: '#05080e',
    tint: '#10b981',
    icon: '#64748b',
    tabIconDefault: '#64748b',
    tabIconSelected: '#10b981',
    // Extended palette
    accent: '#10b981',
    accentSecondary: '#4edea3',
    card: '#000000',
    cardGlass: 'rgba(15, 23, 42, 0.6)',
    border: 'rgba(255, 255, 255, 0.08)',
    success: '#10b981',
    error: '#ffb4ab',
    // Additional dark mode colors
    inputBackground: '#000000',
    inputBorder: 'rgba(255, 255, 255, 0.08)',
    modalBackground: '#05080e',
    headerBackground: '#05080e',
    infoSurface: '#000000',
  },
};

export const InvitationsTheme = {
  light: {
    iconSurface: 'rgba(34, 197, 94, 0.1)',
    iconBorder: 'rgba(34, 197, 94, 0.3)',
    activeTabSurface: 'rgba(34, 197, 94, 0.1)',
    emptyIcon: 'rgba(34, 197, 94, 0.3)',
    icon: ACCENT_GREEN,
    primaryAction: '#22C55E',
    primaryActionText: '#0A0A0F',
    pending: '#F59E0B',
    pendingSurface: 'rgba(245, 158, 11, 0.12)',
    pendingBorder: 'rgba(245, 158, 11, 0.3)',
    pendingText: '#D97706',
    danger: '#DC2626',
    dangerSurface: 'rgba(239, 68, 68, 0.1)',
    dangerBorder: 'rgba(239, 68, 68, 0.3)',
    divider: BORDER_LIGHT,
    expired: '#6B7280',
  },
  dark: {
    iconSurface: 'rgba(45, 212, 191, 0.15)',
    iconBorder: 'rgba(45, 212, 191, 0.4)',
    activeTabSurface: 'rgba(45, 212, 191, 0.2)',
    emptyIcon: 'rgba(45, 212, 191, 0.3)',
    icon: ACCENT_TEAL,
    primaryAction: ACCENT_TEAL,
    primaryActionText: '#0A0A0F',
    pending: '#F59E0B',
    pendingSurface: 'rgba(245, 158, 11, 0.2)',
    pendingBorder: 'rgba(245, 158, 11, 0.4)',
    pendingText: '#FBBF24',
    danger: '#EF4444',
    dangerSurface: 'rgba(239, 68, 68, 0.2)',
    dangerBorder: 'rgba(239, 68, 68, 0.4)',
    divider: BORDER_DARK,
    expired: '#6B7280',
  },
};

export const ExpenseDetailTheme = {
  light: {
    accent: ACCENT_GREEN,
    onAccent: BG_DARK,
    surface: BG_CARD_LIGHT,
    surfaceBorder: BORDER_LIGHT,
    mutedSurface: 'rgba(250, 250, 250, 0.96)',
    mutedSurfaceBorder: BORDER_LIGHT,
    accentSurface: BG_ICON_LIGHT,
    accentSurfaceBorder: 'rgba(34, 197, 94, 0.22)',
    selectedSurface: BG_ICON_LIGHT,
    avatarSurface: 'rgba(34, 197, 94, 0.12)',
    danger: ERROR_COLOR,
    dangerSurface: 'rgba(239, 68, 68, 0.1)',
    dangerBorder: 'rgba(239, 68, 68, 0.22)',
    warning: '#F59E0B',
    neutralPillSurface: 'rgba(107, 114, 128, 0.1)',
    divider: 'rgba(156, 163, 175, 0.35)',
    backgroundAccentTop: 'rgba(34, 197, 94, 0.08)',
    backgroundAccentMiddle: 'rgba(167, 139, 250, 0.06)',
    backgroundAccentBottom: 'rgba(45, 212, 191, 0.05)',
  },
  dark: {
    accent: '#10b981',
    onAccent: '#003827',
    surface: '#000000',
    surfaceBorder: 'rgba(255, 255, 255, 0.08)',
    mutedSurface: '#000000',
    mutedSurfaceBorder: 'rgba(255, 255, 255, 0.08)',
    accentSurface: 'rgba(16, 185, 129, 0.15)',
    accentSurfaceBorder: 'rgba(16, 185, 129, 0.3)',
    selectedSurface: '#000000',
    avatarSurface: '#162032',
    danger: '#ffb4ab',
    dangerSurface: '#93000a',
    dangerBorder: 'rgba(239, 68, 68, 0.3)',
    warning: '#F59E0B',
    neutralPillSurface: 'rgba(155, 166, 184, 0.12)',
    divider: 'rgba(255, 255, 255, 0.08)',
    backgroundAccentTop: 'rgba(16, 185, 129, 0.1)',
    backgroundAccentMiddle: 'rgba(167, 139, 250, 0.06)',
    backgroundAccentBottom: 'rgba(16, 185, 129, 0.05)',
    background: '#05080e',
    textPrimary: '#f8fafc',
    textSecondary: '#9ba6b8',
  },
};

export const FriendsTheme = {
  light: {
    actionSurface: BG_ICON_LIGHT,
    actionBorder: BORDER_ACCENT_LIGHT,
    actionIcon: ACCENT_GREEN,
    primaryButtonText: BG_DARK,
    emptyIconSurface: 'rgba(34, 197, 94, 0.1)',
    settledSurface: 'rgba(107, 114, 128, 0.06)',
    cardSurface: BG_CARD_LIGHT,
    cardBorder: BORDER_LIGHT,
    cardShadow: BG_DARK,
    cardShadowOpacity: 0.06,
    avatarSurface: 'rgba(34, 197, 94, 0.12)',
    branch: ACCENT_GREEN,
    dangerSurface: 'rgba(239, 68, 68, 0.16)',
    onDanger: BG_CARD_LIGHT,
  },
  dark: {
    actionSurface: '#000000',
    actionBorder: 'rgba(255, 255, 255, 0.08)',
    actionIcon: '#10b981',
    primaryButtonText: '#003827',
    emptyIconSurface: '#064e3b',
    settledSurface: '#000000',
    cardSurface: '#000000',
    cardBorder: 'rgba(255, 255, 255, 0.08)',
    cardShadow: 'transparent',
    cardShadowOpacity: 0,
    avatarSurface: '#064e3b',
    branch: '#10b981',
    dangerSurface: '#93000a',
    onDanger: '#ffb4ab',
  },
};

export const FriendDetailTheme = {
  light: {
    actionSurface: BG_ICON_LIGHT,
    actionBorder: BORDER_ACCENT_LIGHT,
    actionIcon: ACCENT_GREEN,
    warningSurface: 'rgba(251, 191, 36, 0.15)',
    warningBorder: 'rgba(251, 191, 36, 0.3)',
    warning: '#F59E0B',
    dangerSurface: 'rgba(239, 68, 68, 0.12)',
    dangerBorder: 'rgba(239, 68, 68, 0.28)',
    danger: ERROR_COLOR,
    surface: BG_CARD_LIGHT,
    surfaceBorder: BORDER_LIGHT,
    mutedSurface: 'rgba(250, 250, 250, 0.96)',
    avatarSurface: 'rgba(34, 197, 94, 0.12)',
    avatarBorder: 'rgba(34, 197, 94, 0.22)',
    positive: SUCCESS_LIGHT,
    positiveSurface: 'rgba(34, 197, 94, 0.1)',
    positiveBorder: 'rgba(34, 197, 94, 0.24)',
    negative: ERROR_COLOR,
    negativeSurface: 'rgba(239, 68, 68, 0.1)',
    settledSurface: BG_ICON_LIGHT,
    onPrimary: BG_DARK,
    onDanger: BG_CARD_LIGHT,
    backgroundAccentTop: 'rgba(34, 197, 94, 0.08)',
    backgroundAccentMiddle: 'rgba(167, 139, 250, 0.06)',
    backgroundAccentBottom: 'rgba(45, 212, 191, 0.05)',
    activityTitle: TEXT_LIGHT,
    activitySecondary: TEXT_SECONDARY_LIGHT,
    activityBadgeSurface: '#E5E7EB',
    activityShadow: '#475569',
    dialogSecondarySurface: '#F3F4F6',
    dialogSecondaryBorder: 'transparent',
  },
  dark: {
    actionSurface: 'rgba(0, 0, 0, 0.6)',
    actionBorder: 'rgba(255, 255, 255, 0.08)',
    actionIcon: '#10b981',
    warningSurface: 'rgba(245, 158, 11, 0.15)',
    warningBorder: 'rgba(245, 158, 11, 0.3)',
    warning: '#F59E0B',
    dangerSurface: 'rgba(136, 29, 36, 0.2)',
    dangerBorder: 'rgba(239, 68, 68, 0.3)',
    danger: '#ffb3b0',
    surface: '#000000',
    surfaceBorder: 'rgba(255, 255, 255, 0.08)',
    mutedSurface: '#000000',
    avatarSurface: '#2d3449',
    avatarBorder: 'rgba(255, 255, 255, 0.08)',
    positive: '#45dfa4',
    positiveSurface: 'rgba(0, 185, 130, 0.1)',
    positiveBorder: 'rgba(69, 223, 164, 0.26)',
    negative: '#ffb3b0',
    negativeSurface: 'rgba(136, 29, 36, 0.2)',
    settledSurface: '#000000',
    onPrimary: '#ffffff',
    onDanger: '#050914',
    backgroundAccentTop: 'rgba(136, 29, 36, 0.2)',
    backgroundAccentMiddle: 'rgba(167, 139, 250, 0.06)',
    backgroundAccentBottom: 'rgba(0, 185, 130, 0.1)',
    activityTitle: TEXT_DARK,
    activitySecondary: TEXT_SECONDARY_DARK,
    activityBadgeSurface: 'rgba(30, 41, 59, 0.6)',
    activityShadow: '#64748b',
    dialogSecondarySurface: '#1E293B',
    dialogSecondaryBorder: 'transparent',
    heroBackground: '#000000',
    heroBorder: 'rgba(255, 255, 255, 0.08)',
    buttonBackground: '#10b981',
    buttonText: '#ffffff',
    background: '#05080e',
    textPrimary: '#F8FAFC',
    textSecondary: '#94A3B8',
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

// Gradient presets for liquid glass effects - Dark mode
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
    destructiveSurface: 'rgba(239, 68, 68, 0.08)',
    bannerSurface: 'rgba(34, 197, 94, 0.1)',
    bannerIconSurface: 'rgba(34, 197, 94, 0.16)',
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
    destructiveSurface: 'rgba(147, 0, 10, 0.3)',
    bannerSurface: '#064e3b',
    bannerIconSurface: '#004f34',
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

export const Gradients = {
  dark: {
    screenBackground: ['#05080e', '#03050a', '#000000'] as [string, string, string],
    cardPrimary: ['#000000', '#000000'] as [string, string],
    cardAccent: ['rgba(255, 255, 255, 0.03)', 'rgba(255, 255, 255, 0.01)'] as [string, string],
    hero: ['#05080e', '#000000'] as [string, string],
    buttonPrimary: ['#2DD4BF', '#14B8A6'] as [string, string],
    purpleAccent: ['#A78BFA', '#8B5CF6'] as [string, string],
    glassOverlay: ['rgba(5, 8, 14, 0.9)', 'rgba(0, 0, 0, 0.95)'] as [string, string],
    cardGlass: ['rgba(0, 0, 0, 0.9)', 'rgba(0, 0, 0, 0.95)'] as [string, string],
  },
  light: {
    screenBackground: ['#F5F5F5', '#F5F5F5', '#F5F5F5'] as [string, string, string],
    cardPrimary: ['#FFFFFF', '#FFFFFF'] as [string, string],
    cardAccent: ['#FFFFFF', '#FFFFFF'] as [string, string],
    hero: ['#F5F5F5', '#F5F5F5'] as [string, string],
    buttonPrimary: ['#22C55E', '#0F4C3A'] as [string, string],
    purpleAccent: ['#FACC15', '#EAB308'] as [string, string],
    glassOverlay: ['#FFFFFF', '#FFFFFF'] as [string, string],
    cardGlass: ['#FFFFFF', '#FFFFFF'] as [string, string],
  },
};

// Glow/shadow effects for ambient UI
