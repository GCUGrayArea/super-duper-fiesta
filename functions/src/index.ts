/**
 * NOTE: Cloud Functions are present but NOT used by default.
 * Rationale: running Functions may incur paid usage. The app currently uses a
 * client-side queue processor. Keep this file for future migration; do not
 * deploy Functions unless you explicitly enable them.
 */
import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';

admin.initializeApp();
const db = admin.firestore();

// Echo behavior disabled for PR5 to avoid duplicate/noisy messages; client handles processing.
// export const processCommandQueue = functions.firestore
//   .document('commandQueue/{canvasId}/commands/{commandId}')
//   .onCreate(async (snap, context) => {
//     const { canvasId } = context.params as any;
//     const cmdRef = snap.ref;
//     await cmdRef.update({ status: 'executing' }).catch(() => {});
//     const data = snap.data() as any;
//     const command: string = data.command || '';
//     const chatRef = db.collection('chats').doc(canvasId).collection('messages');
//     await chatRef.add({
//       canvasId,
//       userId: 'ai-agent',
//       displayName: 'AI Assistant',
//       message: `Server noticed: ${command}`,
//       isAI: true,
//       timestamp: Date.now()
//     });
//     await cmdRef.update({ status: 'complete' });
//   });


