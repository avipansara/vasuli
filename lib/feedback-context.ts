import type { FeedbackContext, FeedbackPicture } from '@/services/feedback-service';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { getLocales } from 'expo-localization';
import { Platform } from 'react-native';

/** Longest edge for attached pictures; keeps three of them under the upload limit. */
const PICTURE_MAX_EDGE = 1600;

/** The device details the feedback sheet tells people it sends. */
export function getFeedbackContext(): FeedbackContext {
  const version = Application.nativeApplicationVersion?.trim() || Constants.expoConfig?.version?.trim() || 'unknown';
  const build = Application.nativeBuildVersion?.trim();
  return {
    platform: Platform.OS,
    appVersion: build ? `${version} (${build})` : version,
    deviceModel: Device.modelName?.trim() || null,
    osVersion: Device.osVersion?.trim() || null,
    locale: getLocales()[0]?.languageTag ?? null,
  };
}

/** The platform name used in the sheet's disclosure. */
export function getFeedbackOsName(): string {
  if (Platform.OS === 'ios') return 'iOS';
  if (Platform.OS === 'android') return 'Android';
  return 'browser';
}

/** Downscales a picked image to a JPEG small enough to send with two others. */
export async function prepareFeedbackPicture(uri: string, width: number, height: number): Promise<FeedbackPicture> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > PICTURE_MAX_EDGE) {
    context.resize(width >= height ? { width: PICTURE_MAX_EDGE } : { height: PICTURE_MAX_EDGE });
  }
  const image = await context.renderAsync();
  const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  context.release();
  image.release();
  if (!result.base64) throw new Error('Picture could not be encoded');
  return { uri: result.uri, type: 'image/jpeg', data: result.base64 };
}
