import { revalidatePath } from 'next/cache';

export function revalidateSgcRoutes() {
  revalidatePath('/');
  revalidatePath('/contratos');
  revalidatePath('/contratos/[id]', 'page');
  revalidatePath('/atas');
  revalidatePath('/atas/[id]', 'page');
  revalidatePath('/fiscais');
  revalidatePath('/auditoria');
  revalidatePath('/importacoes');
}
