// Foto do sabor: reduz no próprio celular (lado maior de 480 px, JPEG) para caber no limite do
// servidor (~300 KB) e não pesar nas listas. Devolve uma data URL.

const LADO_MAXIMO = 480;
const QUALIDADE = 0.78;

function lerArquivo(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result));
    leitor.onerror = () => reject(new Error('Não foi possível ler a foto.'));
    leitor.readAsDataURL(arquivo);
  });
}

function carregarImagem(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const imagem = new Image();
    imagem.onload = () => resolve(imagem);
    imagem.onerror = () => reject(new Error('Esta imagem não pode ser aberta.'));
    imagem.src = url;
  });
}

/** Tamanho final mantendo a proporção; nunca aumenta a imagem. */
export function ladoReduzido(largura: number, altura: number, maximo = LADO_MAXIMO): { largura: number; altura: number } {
  const maior = Math.max(largura, altura);
  if (maior <= maximo) return { largura, altura };
  const razao = maximo / maior;
  return { largura: Math.max(1, Math.round(largura * razao)), altura: Math.max(1, Math.round(altura * razao)) };
}

export async function reduzirFoto(arquivo: File): Promise<string> {
  if (!arquivo.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem.');
  const imagem = await carregarImagem(await lerArquivo(arquivo));
  const { largura, altura } = ladoReduzido(imagem.naturalWidth, imagem.naturalHeight);
  const tela = document.createElement('canvas');
  tela.width = largura;
  tela.height = altura;
  const contexto = tela.getContext('2d');
  if (!contexto) throw new Error('Não foi possível preparar a foto.');
  contexto.drawImage(imagem, 0, 0, largura, altura);
  return tela.toDataURL('image/jpeg', QUALIDADE);
}
