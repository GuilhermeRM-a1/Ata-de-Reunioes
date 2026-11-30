# Ata de Reuniões — URBIA Cataratas

Sistema de gestão de atas de reunião: reuniões, ações e colaboradores, indicadores,
verificação de feriado nacional e relatório consolidado. Autenticação por **JWT**, com
perfis `ADMIN` e `USUARIO`.

```
Ata-de-Reunioes/
├── back-reunioes/    API REST — Spring Boot 4.1.0, Java 17, PostgreSQL
├── reunioes-front/   SPA — Angular 19
└── scripts/
    └── deploy.sh     Provisionamento e deploy na EC2 (Ubuntu)
```

| Camada | Tecnologia |
|---|---|
| Front-end | Angular 19, MDB Angular UI Kit, SweetAlert2 |
| Back-end | Spring Security, Spring Data JPA, Flyway, OpenFeign, springdoc |
| Banco | PostgreSQL |
| Produção | AWS EC2 (Ubuntu), Nginx, systemd |

---

## Deploy na AWS (EC2)

Um único script, `scripts/deploy.sh`, provisiona a instância do zero. Rodar de novo
atualiza a aplicação.

### 1. Crie a instância

| Item | Valor |
|---|---|
| AMI | Ubuntu Server 22.04 ou 24.04 LTS |
| Tipo | `t3.small` (2 GB) ou maior |
| Disco | 20 GB |
| Par de chaves | O seu, para acesso SSH |

### 2. Configure o Security Group

Libere **somente**:

| Porta | Origem | Para quê |
|---|---|---|
| 22 (SSH) | **Seu IP** (nunca `0.0.0.0/0`) | Acesso administrativo |
| 80 (HTTP) | `0.0.0.0/0` | Aplicação (Nginx) |

**Não abra a 5432 (PostgreSQL) nem a 8080 (Spring Boot).** O Nginx é a única porta
pública; o back e o banco conversam só dentro da instância.

### 3. Execute o script

Conecte por SSH e rode (informe sempre `ADMIN_EMAIL` **e** `ADMIN_SENHA`):

```bash
curl -fsSL https://raw.githubusercontent.com/GuilhermeRM-a1/Ata-de-Reunioes/develop/scripts/deploy.sh -o deploy.sh
sudo ADMIN_EMAIL=seu@email.com ADMIN_SENHA=Senha1234 bash deploy.sh
```

A senha do admin deve ter de **8 a 20 caracteres**. Variáveis opcionais: `BRANCH`
(padrão `develop`) e `HOST` (padrão: IP público detectado).

Ao final o script imprime `Pronto: http://<IP-PÚBLICO>/`. Abra no navegador e entre com
o e-mail e a senha informados.

### O que o script faz

| # | Etapa | Detalhe |
|---|---|---|
| 1 | Swap | Cria 2 GB se não houver (o build estoura a memória de instâncias pequenas) |
| 2 | Pacotes | Git, Nginx, PostgreSQL, OpenJDK 17 e Node.js 20 |
| 3 | Banco e segredos | Cria usuário e banco `reunioes`; gera a senha do banco e o `JWT_SECRET` em `/etc/reunioes.env` (permissão 600, só na primeira execução) |
| 4 | Código | `git clone` em `/opt/reunioes-src` (ou `git pull`) |
| 5 | Back-end | `./mvnw package`, jar em `/opt/reunioes.jar`, serviço **systemd** `reunioes` com usuário sem login |
| 6 | Front-end | `npm ci` + `ng build` (produção) em `/var/www/reunioes` |
| 7 | Nginx | Serve o Angular com **fallback de SPA** (`try_files ... /index.html`) e repassa `/api/` e `/auth/` para `127.0.0.1:8080` |
| 8 | Admin inicial | Cadastra pela API (`/auth/register`) e promove a `ADMIN` no banco |

O back sobe com o perfil `prod`: o Flyway aplica o schema e a `seed-prod` (7 reuniões de
demonstração, sem usuários), o Swagger fica desligado e o CORS usa o IP público da
instância. O script **não usa credenciais da AWS**.

### 4. Confira

```bash
systemctl status reunioes nginx postgresql      # os três "active (running)"
curl -i http://localhost:8080/api/reunioes      # 401 = API de pé e protegida
sudo ss -tlnp | grep 5432                       # só 127.0.0.1:5432
```

### 5. Logs

```bash
sudo journalctl -u reunioes -f                    # back-end ao vivo
sudo journalctl -u reunioes -n 100 --no-pager     # últimas 100 linhas
sudo journalctl -u reunioes --since "10 min ago"  # janela de tempo
sudo tail -f /var/log/nginx/error.log             # erros do Nginx
sudo tail -f /var/log/nginx/access.log            # requisições
```

### 6. Atualizar

Rode o mesmo script: ele faz `git pull`, recompila, reinicia o serviço e recarrega o
Nginx, **preservando** banco e segredos. Se o IP público mudar (parar e iniciar a EC2),
rode de novo para atualizar o CORS, ou associe um **Elastic IP**.

### Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Página não abre | Porta 80 fechada no Security Group | Liberar a 80 |
| `502 Bad Gateway` | Back-end não subiu | `sudo journalctl -u reunioes -n 100` |
| Login do admin falha | Senha fora de 8–20 caracteres | Rodar o script de novo com senha válida |
| Erro de CORS | IP da instância mudou | Rodar o script de novo |
| Build morre com `Killed` | Pouca memória | Usar `t3.small` ou maior |

---

## Segurança

- **JWT** (HMAC256) emitido em `/auth/login` e `/auth/register`, com **expiração de 8
  horas**. O token leva `id` e `papel`. A resposta de login devolve `token`, `nome` e
  `papel`.
- **Senhas** gravadas com **BCrypt**. O cadastro público cria sempre `USUARIO`.
- **Spring Security** stateless: só `/auth/login`, `/auth/register` e o Swagger (apenas
  em dev) são públicos. Sem token, token inválido ou expirado, ou credenciais erradas:
  **401**. Token válido sem o papel necessário (`@PreAuthorize`): **403**.
- **CORS** liberado só para as origens de `app.cors.allowed-origins`, definido nos
  arquivos `application*.yml`. Em produção vem de `CORS_ALLOWED_ORIGINS`, sem valor
  padrão: se faltar, a aplicação não sobe.
- **Angular**: `authInterceptor` anexa o `Bearer` token fora de `/auth/`; `authGuard`,
  `adminGuard` e `loginGuard` protegem as rotas; `erroInterceptor` traduz erros da API
  e, em 401, encerra a sessão. O papel e a expiração são lidos do payload do token,
  apenas para a interface; **quem autoriza é o back-end**.
- **Nenhum segredo no repositório.** Senha do banco e `JWT_SECRET` vêm de variáveis de
  ambiente; em produção o `deploy.sh` os gera na própria instância. O `.env` está no
  `.gitignore`; só o `.env.example` é versionado.

> A comunicação em produção é HTTP (porta 80). Para uso real, use domínio e HTTPS
> (por exemplo, Certbot).

---

## Funcionalidades

CRUD de reuniões, ações e colaboradores, persistido em PostgreSQL. Além do CRUD:

| Funcionalidade | Onde |
|---|---|
| Cadastro público e login com JWT | Telas `/cadastro` e `/login` |
| **Dashboard** (reuniões, finalizadas, últimos 3 meses, ações concluídas e pendentes) | Telas de reuniões e ações; `GET /api/dashboard` |
| **Verificação de feriado nacional** via OpenFeign na BrasilAPI | Formulário de reunião; `GET /api/reunioes/feriados?data=aaaa-MM-dd` |
| **Ingestão da análise da IA** (resumo e transcrição) | Somente API: `PATCH /api/reunioes/{id}/ingestao` |
| **Relatório consolidado** (409 se não houver resumo) | Somente API: `GET /api/reunioes/{id}/relatorio` |

---

## Arquitetura

Back-end em camadas, em `br.com.empresa.reunioes`:

| Pacote | Responsabilidade |
|---|---|
| `web` | Controllers, DTOs, mappers web e `RestExceptionHandler` |
| `application` | Services (regras de negócio) |
| `domain` | Entidades, enums, repositories e exceções |
| `infra` | Segurança (JWT, filtro, CORS), cliente Feign e OpenAPI |

O schema é versionado pelo **Flyway** (`ddl-auto: validate`). Uma migration já aplicada
**não se edita**; crie uma nova.

```
db/
├── migration/   schema, em todos os perfis
├── seed-dev/    massa fictícia (perfil dev)
└── seed-prod/   7 reuniões de demonstração, sem usuários (perfil prod)
```

O perfil é escolhido por fora do código (`SPRING_PROFILES_ACTIVE`). Não há perfil padrão
de propósito, para nunca carregar a seed de dev em produção.

---

## Rodando localmente

Pré-requisitos: **JDK 17**, Node.js 20+ e Docker.

**1. Banco**

```bash
cd back-reunioes
cp .env.example .env        # preencha os valores
docker compose up -d postgres
```

O Postgres do contêiner fica em `localhost:5433`. Exemplo de `.env` (valores simples,
sem aspas, espaços ou `$`):

```
DB_URL=jdbc:postgresql://localhost:5433/reunioes
DB_NAME=reunioes
DB_USER=postgres
DB_PASSWORD=sua_senha
JWT_SECRET=<mínimo 32 caracteres; gere com: openssl rand -base64 48>
```

**2. Back-end** (o perfil é obrigatório)

```bash
cd back-reunioes
SPRING_PROFILES_ACTIVE=dev ./mvnw spring-boot:run
```

No PowerShell: `$env:SPRING_PROFILES_ACTIVE = "dev"` e depois `./mvnw spring-boot:run`.
A API sobe em `http://localhost:8080`.

**3. Front-end**

```bash
cd reunioes-front && npm install && npm start
```

Abre em `http://localhost:4200`. O `proxy.conf.json` repassa `/api` e `/auth` para
`localhost:8080`; o código usa só caminhos relativos (`core/config/api.config.ts`).

**Usuários de desenvolvimento** (senha de todos: `senha123`): `ana.fontes@exemplo.com.br`
e `gustavo.sato@exemplo.com.br` (ADMIN); `carlos.prado@exemplo.com.br` (USUARIO).

**Swagger** (somente dev): http://localhost:8080/swagger-ui.html. A coleção do Insomnia
e o manual em `back-reunioes/docs/` não incluem autenticação: faça `POST /auth/login` e
envie `Authorization: Bearer <token>`.

---

## Telas

| Rota | Tela | Acesso |
|---|---|---|
| `/login`, `/cadastro` | Entrada e cadastro de usuário | público |
| `/reunioes` | Dashboard e listagem por status | autenticado |
| `/reunioes/novo`, `/reunioes/:id/editar` | Cadastro e edição de reunião | admin |
| `/reunioes/:id` | Detalhe: resumo, pontos-chave, ações e participantes | autenticado |
| `/acoes` | Ações pendentes e concluídas | autenticado |
| `/colaboradores` | CRUD de colaboradores | admin |

---

## API

Todas as rotas, exceto `/auth/login` e `/auth/register`, exigem
`Authorization: Bearer <token>`. Listagens paginadas aceitam `page`, `size` e `sort`.

| Recurso | Rotas principais | Escrita |
|---|---|---|
| Autenticação `/auth` | `POST /login` (200), `POST /register` (201) | público |
| Reuniões `/api/reunioes` | `GET` (lista e `/{id}`), `POST`, `PUT`, `PATCH`, `DELETE`, `PATCH /{id}/ingestao`, `GET /{id}/relatorio`, `GET /feriados`, `GET /{id}/feriado` | admin |
| Ações `/api/reunioes/acoes` | `GET ?concluida=true\|false`, `GET /reuniao?reuniaoId=`, `POST /{reuniaoId}`, `PUT`, `PATCH`, `DELETE /{reuniaoId}/{id}` | admin |
| Colaboradores `/api/reunioes/colaboradores` | `GET` (lista, `/{id}`, `/email/{email}`), `POST`, `PUT`, `PATCH`, `DELETE` | admin |
| Dashboard `/api/dashboard` | `GET` | autenticado |

Leituras exigem apenas autenticação; criação, edição e exclusão exigem `ADMIN`. A lista
completa com corpos e respostas está no Swagger (dev).

**Erros** seguem ProblemDetail (RFC 7807), sem stack trace:

| Status | Quando |
|---|---|
| 400 | Campo inválido ou ausente, JSON malformado, parâmetro com tipo errado |
| 401 | Sem token, token inválido ou expirado, e-mail ou senha incorretos |
| 403 | Token válido, mas sem o papel necessário |
| 404 | Recurso ou rota inexistente |
| 409 | E-mail já cadastrado, relatório sem resumo da IA, violação de integridade |
| 503 | BrasilAPI (feriados) indisponível |

---

## Testes

```bash
cd back-reunioes && ./mvnw test
cd reunioes-front && npx ng test --watch=false
```

## Contribuindo

Branches saem da `develop` e voltam por Pull Request. Commits seguem Conventional
Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`) com mensagens claras.

## Limitações conhecidas

- `data`, `prazo` e `dataCadastro` são texto, sem validação de formato no banco.
- O front lista reuniões e colaboradores sem paginar (só a primeira página da API).
- Relatório e ingestão existem só na API, sem tela.
- Em produção a comunicação é HTTP; HTTPS depende de domínio e certificado.
