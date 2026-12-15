-- Papel "comercial": entra por código de e-mail e só enxerga o formulário /novo-baas.
-- ATENÇÃO ao rodar: ALTER TYPE ... ADD VALUE não pode ser usado na mesma transação em que o
-- novo valor é referenciado (mesma regra das migrations 0020 e 0022). Rode este arquivo SOZINHO,
-- e só depois a 0039.
alter type user_role add value if not exists 'comercial';
