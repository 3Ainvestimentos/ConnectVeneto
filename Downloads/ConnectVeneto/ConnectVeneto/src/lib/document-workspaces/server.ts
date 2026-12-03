import { getFirestore } from 'firebase-admin/firestore';
import { getFirebaseAdminApp } from '@/lib/firebase-admin';
import {
  DOCUMENT_WORKSPACES_COLLECTION,
  FALLBACK_DOCUMENT_WORKSPACES,
  parseDocumentWorkspaces,
  type DocumentWorkspace,
} from '@/config/document-workspaces';

/**
 * Os espaços da biblioteca lidos pelo servidor (Admin SDK), para as rotas que
 * precisam saber quais abas uma pessoa enxerga — hoje, a busca por IA.
 *
 * Mesma tolerância do client: com a coleção vazia ou um erro de leitura, vale o
 * registro embutido, para a busca não parar de responder por causa do banco.
 */
export async function readDocumentWorkspaces(): Promise<DocumentWorkspace[]> {
  try {
    const db = getFirestore(getFirebaseAdminApp());
    const snapshot = await db.collection(DOCUMENT_WORKSPACES_COLLECTION).get();
    const parsed = parseDocumentWorkspaces(
      snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
    );
    return parsed.length > 0 ? parsed : FALLBACK_DOCUMENT_WORKSPACES;
  } catch {
    return FALLBACK_DOCUMENT_WORKSPACES;
  }
}
