import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { GenericSkeleton } from '@/components/ui/skeleton';
import { useAnalytics } from '@/contexts/analytics-context';
import { useAuth } from '@/contexts/auth-context-otp';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { trackInviteAccepted } from '@/lib/analytics/track';
import { PENDING_INVITE_PATH_KEY, buildInvitePath } from '@/lib/invite-deeplink';
import { invalidateFriendRelationshipSurfaces } from '@/services/friend-relationship-invalidation';
import { friendshipService } from '@/services/friendship-service';
import { invitationService } from '@/services/invitation-service';
import { userService } from '@/services/user-service';
import type { User } from '@/types/database';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';

function firstQueryParam(v: string | string[] | undefined): string | undefined {
    if (v == null) return undefined;
    return Array.isArray(v) ? v[0] : v;
}

export default function InviteScreen() {
    const params = useLocalSearchParams<{
        id: string | string[];
        invitation?: string | string[];
        code?: string | string[];
    }>();
    const id = firstQueryParam(params.id);
    const invitation = params.invitation;
    const inviteCode = firstQueryParam(params.code);
    const { gradients, colors, isDark } = useThemeColors();
    const accentColor = isDark ? '#10b981' : colors.accent;
    // The dark gradient is a bright teal, too light for white text.
    const buttonTextColor = isDark ? '#0A0A0F' : '#fff';
    const { user, isLoading: authLoading } = useAuth();
    const userId = user?.id;
    const { service: analytics } = useAnalytics();
    const queryClient = useQueryClient();

    const [inviter, setInviter] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [processing, setProcessing] = useState(false);

    useEffect(() => {
        if (!id) return;
        const invId = firstQueryParam(invitation);
        const path = buildInvitePath(String(id), invId, inviteCode);
        if (user) {
            AsyncStorage.removeItem(PENDING_INVITE_PATH_KEY).catch(() => undefined);
        } else {
            AsyncStorage.setItem(PENDING_INVITE_PATH_KEY, path).catch(() => undefined);
        }
    }, [id, invitation, inviteCode, user]);

    useEffect(() => {
        async function loadInviter() {
            // Only signed-in people may look up who sent an invite.
            if (!id || !userId) return;
            try {
                const inviterUser = await userService.getInviteProfile(String(id));
                setInviter(inviterUser);
            } catch (error) {
                console.error('Error loading inviter:', error);
                Alert.alert('Error', 'Invalid invitation link');
                router.replace('/');
            } finally {
                setLoading(false);
            }
        }
        loadInviter();
    }, [id, userId]);

    const handleAccept = async () => {
        if (!inviter || !user) return;

        if (user.id === inviter.id) {
            Alert.alert('Error', 'You cannot accept your own invitation');
            router.replace('/');
            return;
        }

        setProcessing(true);
        try {
            const invitationId = firstQueryParam(invitation);

            // Attempt formal invitation acceptance if present
            let isFormalInvite = false;
            try {
                const result = await invitationService.acceptInvitationFromLink({
                    invitationId,
                    inviterId: inviter.id,
                    inviteeEmail: user.email,
                });

                if (result.outcome === 'declined') {
                    Alert.alert(
                        'Invitation declined',
                        'This invitation was declined, so it can no longer be accepted.',
                    );
                    router.replace('/');
                    return;
                }
                if (result.outcome === 'expired') {
                    Alert.alert(
                        'Invitation expired',
                        'This invitation has expired. Ask your friend to send a new one.',
                    );
                    router.replace('/');
                    return;
                }
                if (result.outcome === 'accepted') {
                    isFormalInvite = true;
                }
            } catch (inviteErr) {
                console.warn('[InviteScreen] Formal invite lookup skipped:', inviteErr);
            }

            // The server connects immediately only when the inviter consented
            // (private link code or an email invitation); otherwise it sends
            // the inviter a friend request.
            const outcome = await friendshipService.acceptInvite(inviter.id, {
                invitationId,
                code: inviteCode,
            });

            // Invalidate query caches across app
            await invalidateFriendRelationshipSurfaces(queryClient, user.id, inviter.id);

            if (outcome === 'accepted') {
                trackInviteAccepted(analytics, isFormalInvite ? 'email' : 'link');
            }

            await AsyncStorage.removeItem(PENDING_INVITE_PATH_KEY).catch(() => undefined);
            if (outcome === 'accepted') {
                Alert.alert('Connected', `You are now connected with ${inviter.name}.`);
            } else {
                Alert.alert(
                    'Friend request sent',
                    `${inviter.name} will see your request in Invitations.`,
                );
            }
            router.replace('/(tabs)');
        } catch (error) {
            console.error('Error accepting invitation:', error);
            Alert.alert('Error', 'Failed to connect with user');
        } finally {
            setProcessing(false);
        }
    };

    if (authLoading || (user && loading)) {
        return (
            <View style={styles.container}>
                <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
                <GenericSkeleton />
            </View>
        );
    }

    if (user && !inviter) {
        return (
            <View style={styles.container}>
                <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
                <View style={styles.content}>
                    <IconSymbol name="exclamationmark.triangle.fill" size={64} color={colors.error} />
                    <ThemedText style={styles.errorText}>Invitation not found</ThemedText>
                    <TouchableOpacity onPress={() => router.replace('/')} style={styles.button}>
                        <ThemedText style={[styles.buttonText, { color: colors.tint }]}>Go Home</ThemedText>
                    </TouchableOpacity>
                </View>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />

            <View style={styles.content}>
                <View style={[styles.avatarContainer, {
                    backgroundColor: isDark ? '#064e3b' : 'rgba(34, 197, 94, 0.12)',
                    borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : 'rgba(34, 197, 94, 0.25)',
                }]}>
                    {inviter ? (
                        <ThemedText style={[styles.avatarText, { color: accentColor }]}>
                            {inviter.name.charAt(0).toUpperCase()}
                        </ThemedText>
                    ) : (
                        <IconSymbol name="person.badge.plus" size={44} color={accentColor} />
                    )}
                </View>

                <ThemedText type="title" style={[styles.title, !isDark && { color: colors.text }]}>
                    {inviter?.name ?? 'A friend'} invited you!
                </ThemedText>

                <ThemedText style={[styles.subtitle, !isDark && { color: colors.textSecondary }]}>
                    {inviter ? 'Connect on Vasuli to split expenses seamlessly.' : 'Sign in or create an account to connect with them on Vasuli.'}
                </ThemedText>

                <TouchableOpacity
                    onPress={inviter ? handleAccept : () => router.replace('/(auth)/sign-in-otp')}
                    disabled={processing}
                    accessibilityRole="button"
                    style={[styles.primaryButton, { opacity: processing ? 0.7 : 1 }]}
                >
                    <LinearGradient
                        colors={gradients.buttonPrimary}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.gradientButton}
                    >
                        {processing ? (
                            <ThemedText style={[styles.buttonText, { color: buttonTextColor }]}>Connecting...</ThemedText>
                        ) : !inviter ? (
                            <ThemedText style={[styles.buttonText, { color: buttonTextColor }]}>Sign in</ThemedText>
                        ) : (
                            <>
                                <IconSymbol name="checkmark" size={20} color={buttonTextColor} />
                                <ThemedText style={[styles.buttonText, { color: buttonTextColor }]}>Accept & Connect</ThemedText>
                            </>
                        )}
                    </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity
                    onPress={() => router.replace(inviter ? '/' : '/(auth)/sign-up-otp')}
                    accessibilityRole="button"
                    style={styles.secondaryButton}
                >
                    <ThemedText
                        type={inviter ? 'default' : 'defaultSemiBold'}
                        style={[styles.secondaryButtonText, { color: inviter ? colors.textSecondary : accentColor }]}>
                        {inviter ? 'Skip for now' : 'Create an account'}
                    </ThemedText>
                </TouchableOpacity>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    content: {
        width: '100%',
        padding: 32,
        alignItems: 'center',
    },
    avatarContainer: {
        width: 100,
        height: 100,
        borderRadius: 24,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        marginBottom: 24,
    },
    avatarText: {
        fontSize: 40,
        lineHeight: 48,
        fontWeight: '700',
    },
    title: {
        textAlign: 'center',
        marginBottom: 12,
    },
    subtitle: {
        textAlign: 'center',
        fontSize: 16,
        opacity: 0.7,
        marginBottom: 40,
    },
    errorText: {
        fontSize: 18,
        marginTop: 16,
        marginBottom: 24,
    },
    button: {
        padding: 16,
    },
    primaryButton: {
        width: '100%',
        borderRadius: 16,
        overflow: 'hidden',
        marginBottom: 16,
        elevation: 1,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
    },
    gradientButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 18,
        gap: 8,
    },
    buttonText: {
        fontSize: 18,
        fontWeight: '600',
    },
    secondaryButton: {
        padding: 16,
    },
    secondaryButtonText: {
        fontSize: 16,
    },
});
