#!/usr/bin/env node
/**
 * scripts/audit.js - Motor Universal DevSecOps de Auditoria de Segurança (v2.7.0)
 * 
 * Executa checagens mecânicas dos 18 pilares de segurança em qualquer repositório.
 * Zero dependências externas.
 * 
 * Uso:
 *   node audit.js                       -> Auditoria completa
 *   node audit.js --pilares=2,3,5       -> Auditoria seletiva por pilares
 *   node audit.js --json                -> Emite relatório em formato JSON estruturado
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');
const core = require('./lib/suite-core');

const AUDIT_VERSION = '2.9.1';

// Regras cujas evidências podem conter segredos: somente elas são mascaradas no relatório.
const SECRET_RULE_IDS = new Set([
  'HARDCODED_SECRET_DETECTED',
  'JWT_SECRET_FALLBACK',
  'RULE_WEBHOOK_MISSING_HMAC_SIGNATURE',
  'DB_SUPERUSER_CONNECTION',
  'RULE_AUTH_HARDCODED_MASTER_PASSWORDS',
  'RULE_AUTH_MFA_UNIVERSAL_BYPASS'
]);

const args = process.argv.slice(2);
const isJsonOutput = args.includes('--json');
const sarifArg = args.find((a) => a === '--sarif' || a.startsWith('--sarif='));
const isSarifOutput = Boolean(sarifArg);
const sarifOutFile = sarifArg && sarifArg.includes('=') ? sarifArg.split('=')[1] : null;
const shouldFix = args.includes('--fix') || args.includes('--autofix');
const isDryRun = args.includes('--dry-run');
const noBackup = args.includes('--no-backup');
const pilaresArg = args.find((a) => a.startsWith('--pilares=') || a.startsWith('--pillars='));
const targetDirArg = args.find((a) => !a.startsWith('--'));

const projectDir = targetDirArg ? path.resolve(targetDirArg) : process.cwd();

// 1. Carregar Configuração e Exceções
const defaultAuditConfig = {
  autoDetect: true,
  exclude: ['node_modules', '.git', 'dist', 'build', '.code-map', '.next'],
  pilaresAtivos: null,
  rules: {
    minBcryptRounds: 10,
    secretsScan: {
      ignorePaths: ['node_modules', '.git', 'dist', 'build', '.code-map', '.next'],
      regexPatterns: [
        'AKIA[0-9A-Z]{16}',
        'AIza[0-9A-Za-z\\-_]{35}',
        '-----BEGIN (?:RSA |EC )?PRIVATE KEY-----',
        'ghp_[0-9a-zA-Z]{36}',
        'sk-proj-[a-zA-Z0-9_-]{30,}',
        'sk-ant-api03-[a-zA-Z0-9\\-_]{20,}',
        'whsec_[a-zA-Z0-9]{24,}',
        'xoxb-[0-9]{10,}-[0-9]{10,}-[a-zA-Z0-9]{20,}'
      ]
    }
  },
  exceptionsFile: '.audit-exceptions.json'
};

function loadConfig() {
  const configPath = path.join(projectDir, 'audit.config.json');
  if (fs.existsSync(configPath)) {
    try {
      const userCfg = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      return {
        ...defaultAuditConfig,
        ...userCfg,
        rules: {
          ...defaultAuditConfig.rules,
          ...(userCfg.rules || {}),
          secretsScan: {
            ...defaultAuditConfig.rules.secretsScan,
            ...((userCfg.rules && userCfg.rules.secretsScan) || {})
          }
        }
      };
    } catch (e) {
      console.warn('⚠️  audit.config.json corrompido, usando auto-detecção.');
    }
  }
  return defaultAuditConfig;
}

function loadExceptions(config) {
  const excPath = path.join(projectDir, config.exceptionsFile || '.audit-exceptions.json');
  if (fs.existsSync(excPath)) {
    try {
      const list = JSON.parse(fs.readFileSync(excPath, 'utf-8'));
      const now = new Date();
      return list.filter((exc) => {
        if (!exc.expiraEm) return false;
        return new Date(exc.expiraEm) > now;
      });
    } catch (e) {
      return [];
    }
  }
  return [];
}

const config = loadConfig();
const selectedPilares = pilaresArg
  ? pilaresArg.split('=')[1].split(',').map(Number)
  : (Array.isArray(config.pilaresAtivos) ? config.pilaresAtivos.map(Number) : null);
const validExceptions = loadExceptions(config);
const findings = [];

/** Chamada de cliente HTTP (`await api.post('/login', dados)`), e não a declaração de uma rota com handler. */
function isHttpClientCall(line) {
  if (/=>|\bfunction\b|\breq\b|handler|controller/i.test(line)) return false;
  return /\bawait\s/.test(line) || /\b(?:axios|api|http|client|request|supertest|agent)\s*\.(?:post|put)\b/i.test(line);
}

function maskSecret(val) {
  if (!val || val.length < 8) return '****';
  return val.slice(0, 4) + '****' + val.slice(-3);
}

function isExcepted(ruleId, filePath) {
  return validExceptions.some((exc) => {
    return exc.id === ruleId && (!exc.arquivo || filePath.includes(exc.arquivo));
  });
}

function addFinding({ id, pilar, severity, file, line, message, evidence, remediation, fingerprintKey, pkg }) {
  if (selectedPilares && !selectedPilares.includes(pilar)) return;
  // Pilar 16 (Segredos & Credenciais) NUNCA pode ser suprimido via .audit-exceptions.json
  if (pilar !== 16 && isExcepted(id, file)) return;

  const relFile = path.isAbsolute(file)
    ? path.relative(projectDir, file).replace(/\\/g, '/')
    : file.replace(/\\/g, '/');

  const finding = {
    id,
    pilar,
    severity,
    file: relFile,
    line: line || 1,
    message,
    // Mascara apenas evidências de regras que podem conter segredos; as demais ficam legíveis (truncadas)
    evidence: evidence
      ? (SECRET_RULE_IDS.has(id) ? maskSecret(evidence.trim()) : evidence.trim().slice(0, 180))
      : undefined,
    remediation
  };
  // Achados sem linha própria (lockfile, tsconfig) informam uma chave estável para o fingerprint/baseline
  if (fingerprintKey) finding.fingerprintKey = fingerprintKey;
  // Pacote afetado (usado pelo --fix para corrigir só o pacote do achado)
  if (pkg) finding.pkg = pkg;
  findings.push(finding);
}

// 2. Leitura Recursiva Resiliente de Arquivos
const defaultIgnoreList = Array.from(new Set([
  ...(config.exclude || []),
  ...((config.rules && config.rules.secretsScan && config.rules.secretsScan.ignorePaths) || []),
  'node_modules', '.git', 'dist', 'build', '.code-map'
]));

// Varredura única do núcleo comum (respeita ignores padrão, config.exclude e .gitignore)
const allFiles = core.walkFiles(projectDir, { extraIgnores: defaultIgnoreList });
const codeFiles = allFiles.filter((f) => /\.(ts|tsx|js|jsx|py|go|php|java)$/.test(f));

// 3. Execução dos Pilares Mecânicos

// Pilar 1: Build TypeScript
if (!selectedPilares || selectedPilares.includes(1)) {
  const tsConfig = path.join(projectDir, 'tsconfig.json');
  if (fs.existsSync(tsConfig)) {
    try {
      execSync('npx tsc --noEmit', { cwd: projectDir, stdio: 'pipe' });
    } catch (err) {
      const output = err.stdout ? err.stdout.toString() : err.message;
      // Chave estável: o conjunto de erros do tsc sem posição (linha,coluna) e sem cores.
      // Um erro novo muda a chave, então o baseline não esconde falhas novas de tipagem.
      const tsErrors = Array.from(new Set(
        output
          .split('\n')
          .map((l) => l.replace(/\x1b\[[0-9;]*m/g, ''))
          .filter((l) => /error TS\d+/.test(l))
          .map((l) => l.replace(/\(\d+,\d+\)/g, '').replace(/:\d+:\d+(?=\s+-\s+error)/g, '').trim())
      )).sort();
      const tscDigest = crypto.createHash('sha1').update(tsErrors.length > 0 ? tsErrors.join('\n') : output).digest('hex').slice(0, 16);
      addFinding({
        id: 'TYPESCRIPT_BUILD_FAIL',
        pilar: 1,
        severity: 'HIGH',
        file: 'tsconfig.json',
        message: 'Falha no build do TypeScript (erros de tipo ou sintaxe detectados).',
        evidence: output.split('\n')[0],
        remediation: 'Corrija os erros de tipagem apontados pelo compilador antes de prosseguir.',
        fingerprintKey: `tsc:${tscDigest}`
      });
    }
  }
}

// Pilar 16: Segredos & Git
if (!selectedPilares || selectedPilares.includes(16)) {
  // Verifica se .env está no git
  const envFile = path.join(projectDir, '.env');
  if (fs.existsSync(envFile)) {
    try {
      const inGit = execSync('git ls-files .env', { cwd: projectDir, stdio: 'pipe' }).toString().trim();
      if (inGit) {
        addFinding({
          id: 'ENV_COMMITTED_IN_GIT',
          pilar: 16,
          severity: 'CRITICAL',
          file: '.env',
          message: 'Arquivo .env está rastreado no repositório Git! Risco crítico de vazamento de credenciais.',
          remediation: 'Remova do git com git rm --cached .env e adicione .env ao .gitignore.'
        });
      }
    } catch (e) {}
  }

  // Regex de segredos no código (resetando lastIndex a cada linha para evitar perda de matches com flag /g)
  const secretPatterns = config.rules.secretsScan.regexPatterns.map((p) => new RegExp(p, 'g'));
  for (const file of codeFiles) {
    if (path.basename(file) === 'audit.js') continue;
    try {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        for (const pattern of secretPatterns) {
          pattern.lastIndex = 0;
          const match = pattern.exec(line);
          if (match) {
            addFinding({
              id: 'HARDCODED_SECRET_DETECTED',
              pilar: 16,
              severity: 'CRITICAL',
              file,
              line: idx + 1,
              message: 'Possível credencial ou chave privada encontrada no código fonte.',
              evidence: match[0],
              remediation: 'Mova a credencial imediatamente para variável de ambiente (.env) e rotacione a chave exposta.'
            });
          }
        }
      });
    } catch (e) {}
  }
}

// Pilar 2, 3, 4, 5, 6, 7, 8, 9, 12, 14, 15, 18: Padrões estáticos no código
for (const file of codeFiles) {
  try {
    // Ignora arquivos de suíte de testes (.test.js, .spec.js, .check.js) nas regras de lógica de aplicação
    // (o Pilar 16 acima continua escaneando todos os arquivos em busca de segredos reais).
    if (/\.(?:test|spec|check)\.[jt]sx?$/i.test(file)) {
      continue;
    }

    const content = fs.readFileSync(file, 'utf-8');

    // Ignora o próprio motor de auditoria para evitar falsos positivos nos padrões de regex
    if (path.basename(file) === 'audit.js' && content.includes('addFinding({')) {
      continue;
    }

    const lines = content.split('\n');

    lines.forEach((line, idx) => {
      const lineNum = idx + 1;
      const trimmedLine = line.trim();
      const isComment = trimmedLine.startsWith('//') || trimmedLine.startsWith('*') || trimmedLine.startsWith('/*') || trimmedLine.startsWith('#') || /^\d+\.\s/.test(trimmedLine);
      if (isComment) return;

      // =========================================================================
      // 🛡️ 1. CONTROLE DE ACESSO & AUTENTICAÇÃO (BOLA, BACKDOORS & BYPASSES)
      // =========================================================================

      // 1A. RULE_AUTH_HARDCODED_MASTER_PASSWORDS (CRITICAL)
      const masterArrayRegex = /(?:const|let|var)\s+([a-zA-Z0-9_$]*(?:master|bypass|backdoor|devPass|superPass|universal|override)[a-zA-Z0-9_$]*(?:pass|token|secret|key|credential)[a-zA-Z0-9_$]*)\s*=\s*\[/i;
      const commonBypassArrayRegex = /(?:const|let|var)\s+([a-zA-Z0-9_$]+(?:pass|token|key|cred)?)\s*=\s*\[\s*(?:['"][^'"]+['"]\s*,\s*)*['"](?:admin123|999999|admin|123456|pass123|root|secret123|master123)['"]/i;
      const devPassComparison = /(?:password|pass|senha)\s*===?\s*['"](?:admin123|password123|devPass|root|123456|master123)['"]/i;
      const devPassNamed = /if\s*\(.*(?:password|pass|senha)\s*===?\s*(?:DEV_PASS|MASTER_PASSWORD|BACKDOOR_PASSWORD|DEV_PASSWORD)/i;
      const plaintextCompareRegex = /(?:user|account|usuario|usr|dbUser|record)\.(?:password|pass|senha|hash)\s*===?\s*(?:req\.body\.)?(?:password|pass|senha|reqPassword|inputPassword)/i;
      const plaintextCompareInverse = /(?:req\.body\.)?(?:password|pass|senha|inputPassword)\s*===?\s*(?:user|account|usuario|usr|dbUser|record)\.(?:password|pass|senha|hash)/i;
      const directPasswordCompare = /if\s*\(\s*(?:req\.body\.)?password\s*===?\s*(?:user|account)\.password\s*\)/i;
      const sqlPartialAuth = /(?:SELECT|FROM)\s+.*(?:users?|accounts?|usuarios?)\s+.*WHERE\s+.*(?:email|username|usuario)\s+LIKE\s+['"`]?%.*%/i;
      const templatePartialAuth = /(?:email|username|usuario)\s+LIKE\s+['"`]?%\$\{[^}]+\}%/i;
      const ormPartialAuth = /(?:email|username)\s*:\s*\{\s*(?:contains|startsWith)\s*:\s*(?:req\.body|email|username)/i;

      if (masterArrayRegex.test(line) || commonBypassArrayRegex.test(line) || devPassComparison.test(line) || devPassNamed.test(line) || plaintextCompareRegex.test(line) || plaintextCompareInverse.test(line) || directPasswordCompare.test(line) || sqlPartialAuth.test(line) || templatePartialAuth.test(line) || (ormPartialAuth.test(line) && /login|auth|signin|user/i.test(file))) {
        addFinding({
          id: 'RULE_AUTH_HARDCODED_MASTER_PASSWORDS',
          pilar: 2,
          severity: 'CRITICAL',
          file,
          line: lineNum,
          message: 'Credencial mestre, backdoor ou bypass de senha hardcoded detectado no código.',
          evidence: line,
          remediation: 'Elimine senhas mestres e condicionais de bypass. Utilize autenticação forte via RBAC com senhas hasheadas por bcrypt/argon2 e busca exata de usuário.'
        });
      }

      // 1B. RULE_AUTH_MFA_UNIVERSAL_BYPASS (CRITICAL)
      const mfaBypassRegex = /(?:if\s*\(.*|\b)(?:code|otp|token|mfaCode|smsCode|authCode|twoFactorCode)\s*===?\s*['"](?:999999|000000|123456|888888|111111|123123|654321)['"]/i;
      const mfaBypassNamedConst = /(?:if\s*\(.*|\b)(?:code|otp|token|mfaCode|smsCode)\s*===?\s*(?:DEV_UNIVERSAL_CODE|MASTER_OTP|BYPASS_OTP|UNIVERSAL_CODE|DEV_OTP|MFA_BYPASS)/i;
      if (mfaBypassRegex.test(line) || mfaBypassNamedConst.test(line)) {
        addFinding({
          id: 'RULE_AUTH_MFA_UNIVERSAL_BYPASS',
          pilar: 2,
          severity: 'CRITICAL',
          file,
          line: lineNum,
          message: 'Bypass universal de segundo fator (MFA/OTP) com código fixo/estático detectado.',
          evidence: line,
          remediation: 'Remova qualquer código OTP estático. Valide o segundo fator contra HMAC criptográfico (RFC 6238 TOTP) ou token efêmero com expiração no banco.'
        });
      }

      // Janela de contexto local da função/handler atual (evita que outra rota no mesmo arquivo mascare uma vulnerabilidade)
      const localWindow = lines.slice(Math.max(0, idx - 15), Math.min(lines.length, idx + 15)).join('\n');

      // 1C. RULE_BOLA_IDOR_MISSING_OWNERSHIP_CHECK (HIGH)
      const idorQueryRegex = /(?:prisma\.\w+\.(?:findUnique|findFirst|update|delete)|findOneAndDelete|findByIdAndUpdate|findById)\s*\(\s*\{\s*where:\s*\{\s*id:\s*(?:req\.params\.id|id)\s*\}\s*\}/i;
      const idorSqlRegex = /(?:SELECT|UPDATE|DELETE)\s+FROM\s+\w+\s+WHERE\s+id\s*=\s*(?:\$1|\?|req\.params\.id)/i;
      const idorDbQueryRegex = /db\.query\s*\(\s*['"`](?:SELECT|UPDATE|DELETE)[^'"`]*WHERE\s+id\s*=\s*(?:\$1|\?)[^'"`]*,\s*\[(?:req\.params\.)?id\]/i;
      if (idorQueryRegex.test(line) || idorSqlRegex.test(line) || idorDbQueryRegex.test(line)) {
        const hasOwnershipInWindow = /userId|tenantId|ownerId|user\.id|req\.user|isAdmin|ensureOwnership|requireAuth|requireRole|isOwner|checkOwnership/i.test(localWindow);
        if (!hasOwnershipInWindow) {
          addFinding({
            id: 'RULE_BOLA_IDOR_MISSING_OWNERSHIP_CHECK',
            pilar: 15,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Endpoint/consulta manipula recurso por ID sem validar propriedade do usuário (req.user.id) ou perfil administrativo (BOLA/IDOR).',
            evidence: line,
            remediation: 'Escopar a consulta ao proprietário do recurso: { where: { id: req.params.id, userId: req.user.id } } ou aplicar middleware de validação de propriedade.'
          });
        }
      }

      // 1D. RULE_MASS_ASSIGNMENT_UNSANITIZED_BODY (HIGH)
      const massAssignOrm = /(?:prisma\.\w+\.(?:update|upsert|create)|db\.\w+\.(?:update|create)|(?:User|Account|Profile|Order|Customer|Ticket)\.(?:update|create|findByIdAndUpdate))\s*\(\s*(?:\{[^}]*data:\s*req\.body\b|[^)]*,\s*req\.body\b|\{\s*req\.body\s*\}|req\.body\s*[,)])/i;
      const massAssignExplicit = /data:\s*req\.body\b/i;
      if (massAssignOrm.test(line) || (massAssignExplicit.test(line) && /(?:update|create|upsert)/i.test(line))) {
        const hasWhitelistInWindow = /(?:req\.body\s*=\s*[^;]*\.(?:pick|omit|parse)\(|whitelist:\s*true)/i.test(localWindow);
        if (!hasWhitelistInWindow) {
          addFinding({
            id: 'RULE_MASS_ASSIGNMENT_UNSANITIZED_BODY',
            pilar: 15,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Atualização/inserção em banco consumindo req.body diretamente sem schema Zod de whitelist (.pick(), .omit()) ou DTO explícito (Mass Assignment).',
            evidence: line,
            remediation: 'Desestruture estritamente os campos permitidos ou use Zod com schema de whitelist: const safeData = updateSchema.parse(req.body).'
          });
        }
      }

      // 1E. RULE_AUTH_INFO_DISCLOSURE_IN_ERRORS (MEDIUM)
      const passwordLeakInError = /message\s*:\s*['"`][^'"`]*(?:a senha [eé]|a senha correta|senha é|password is|the password is|senha temporária:)[^'"`]*['"`]/i;
      const emailListLeakInError = /message\s*:\s*['"`][^'"`]*(?:e-mails? válidos?|contas válidas|valid emails?:?|usuários permitidos:?)[^'"`]*['"`]/i;
      const errorStatusWithHint = /(?:status\((?:400|401|404)\)\.(?:json|send)|send\((?:400|401|404))\s*\(\s*\{[^}]*(?:valid_emails|valid_users|password_hint|correct_password)/i;
      if (passwordLeakInError.test(line) || emailListLeakInError.test(line) || errorStatusWithHint.test(line)) {
        addFinding({
          id: 'RULE_AUTH_INFO_DISCLOSURE_IN_ERRORS',
          pilar: 8,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Resposta de erro HTTP expõe dicas explícitas de senha ou listas de contas/e-mails válidos para enumeração de usuários.',
          evidence: line,
          remediation: 'Retorne mensagens de erro genéricas e neutras (ex: "Credenciais inválidas") sem revelar senhas ou e-mails corporativos válidos.'
        });
      }

      // =========================================================================
      // 🌐 2. REDE, WEBHOOKS & COMUNICAÇÃO ASSÍNCRONA
      // =========================================================================

      // 2A. RULE_WEBHOOK_MISSING_HMAC_SIGNATURE (HIGH)
      const webhookSecretFallback = /(?:const|let|var)\s+\w*(?:webhook|whSec|webhookSecret|stripeSecret|hubSecret)\w*\s*=\s*process\.env\.\w+\s*\|\|\s*['"][^'"]+['"]/i;
      const webhookHardcodedVerifyToken = /(?:verifyToken|verify_token|hub_verify_token)\s*===?\s*['"][a-zA-Z0-9_\-\.]{3,}['"]/i;
      const isWebhookRouteLine = /(?:\.post|\.use)\s*\(\s*['"]\/(?:api\/)?(?:webhooks?|whatsapp\/webhook|stripe\/webhook|meta\/webhook|mercadopago\/webhook|github\/webhook)['"]/i.test(line);

      if (webhookSecretFallback.test(line) || webhookHardcodedVerifyToken.test(line)) {
        addFinding({
          id: 'RULE_WEBHOOK_MISSING_HMAC_SIGNATURE',
          pilar: 14,
          severity: 'HIGH',
          file,
          line: lineNum,
          message: 'Token de verificação ou secret de webhook com fallback estático hardcoded detectado.',
          evidence: line,
          remediation: 'Exija o segredo de webhook obrigatoriamente através de variável de ambiente (process.env) sem fallback estático em código.'
        });
      } else if (isWebhookRouteLine) {
        const webhookWindow = lines.slice(Math.max(0, idx - 5), Math.min(lines.length, idx + 35)).join('\n');
        const hasHmacVerification = /createHmac|constructEvent|timingSafeEqual|x-hub-signature|stripe-signature|svix|verifyWebhookSignature/i.test(webhookWindow);
        if (!hasHmacVerification) {
          addFinding({
            id: 'RULE_WEBHOOK_MISSING_HMAC_SIGNATURE',
            pilar: 14,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Rota de webhook externo registrada sem validação de assinatura criptográfica HMAC (ex: x-hub-signature-256 ou stripe-signature).',
            evidence: line,
            remediation: 'Implemente a validação de assinatura HMAC-SHA256 (crypto.createHmac ou SDK oficial) utilizando o raw body da requisição antes de processar eventos.'
          });
        }
      }

      // 2B. RULE_WEBSOCKET_UNAUTHENTICATED_ROOMS (HIGH)
      const socketJoinRoomRegex = /socket\.on\s*\(\s*['"](?:join_ticket|join_room|join_channel|join_chat|join_order|join_private)['"]/i;
      if (socketJoinRoomRegex.test(line)) {
        const hasSocketAuthCheck = /socket\.(?:user|data\.user|handshake\.auth)|verifyToken|jwt\.verify|authenticate/i.test(content);
        if (!hasSocketAuthCheck) {
          addFinding({
            id: 'RULE_WEBSOCKET_UNAUTHENTICATED_ROOMS',
            pilar: 2,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Inscrição em sala WebSocket (Socket.IO join) permitida sem autenticação prévia ou verificação de permissão do usuário.',
            evidence: line,
            remediation: 'Autentique o socket no handshake (io.use(socketAuthMiddleware)) e valide permissão de acesso à sala antes de executar socket.join().'
          });
        }
      }

      const socketPresenceRegex = /socket\.on\s*\(\s*['"](?:presence|status|user_online|join_user)['"]/i;
      if (socketPresenceRegex.test(line)) {
        const sliceAfter = lines.slice(idx, idx + 10).join('\n');
        if (/(?:data|payload|msg)\.user_?id/i.test(sliceAfter) && !/socket\.(?:data\.user|user|handshake)/i.test(sliceAfter)) {
          addFinding({
            id: 'RULE_WEBSOCKET_UNAUTHENTICATED_ROOMS',
            pilar: 2,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Evento de presença/status WebSocket consome userId enviado diretamente pelo cliente sem validação contra o handshake autenticado.',
            evidence: line,
            remediation: 'Utilize exclusivamente a identidade autenticada do socket (socket.data.userId ou socket.user.id) para gerenciar eventos de presença, ignorando identificadores enviados pelo cliente.'
          });
        }
      }

      // 2C. RULE_SSRF_UNVALIDATED_MEDIA_DOWNLOAD (HIGH)
      const ssrfCallRegex = /(?:axios(?:\.get)?|fetch|needle\.get|http\.get|https\.get)\s*\(\s*(?:req\.(?:query|body|params)\.(?:url|target|mediaUrl|downloadUrl|link)|url|mediaUrl|targetUrl|userUrl)\b/i;
      if (ssrfCallRegex.test(line)) {
        const hasSsrfProtection = /(?:127\.0\.0\.1|169\.254\.169\.254|isPrivateIP|ssrfFilter|validateUrl|isLocalIP|isAllowedDomain|ipRange|allowedHosts)/i.test(localWindow);
        if (!hasSsrfProtection) {
          addFinding({
            id: 'RULE_SSRF_UNVALIDATED_MEDIA_DOWNLOAD',
            pilar: 10,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Chamada HTTP de saída consome URL fornecida pelo usuário sem validar ou bloquear faixas de IP locais/internas (SSRF).',
            evidence: line,
            remediation: 'Resolva o DNS e bloqueie conexões para IPs locais ou de metadados da nuvem (localhost, 127.0.0.1, 10.0.0.0/8, 192.168.0.0/16, 169.254.169.254).'
          });
        }
      }

      // =========================================================================
      // 📦 3. CRIPTOGRAFIA, ARQUIVOS & CLIENTES DESKTOP
      // =========================================================================

      // 3A. RULE_TIMING_ATTACK_STRING_COMPARE (MEDIUM)
      const timingAttackRegexA = /(?:signature|expectedSignature|hmac|expectedHmac|secretToken|expectedToken|clientSignature)\s*===?\s*(?:clientSignature|signature|hmac|incomingSig|receivedSignature|token|expectedSignature|expectedHmac)/i;
      const timingAttackRegexB = /(?:clientSignature|receivedSignature|incomingSig|clientSig|sig)\s*===?\s*(?:signature|expectedSignature|hmac|secretToken|expectedHmac)/i;
      if ((timingAttackRegexA.test(line) || timingAttackRegexB.test(line)) && !content.includes('timingSafeEqual')) {
        addFinding({
          id: 'RULE_TIMING_ATTACK_STRING_COMPARE',
          pilar: 6,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Comparação de token/secret/assinatura HMAC usando operador simples (=== ou ==) suscetível a ataque de timing.',
          evidence: line,
          remediation: 'Utilize crypto.timingSafeEqual(Buffer.from(sigA), Buffer.from(sigB)) para comparação em tempo constante.'
        });
      }

      // 3B. RULE_STORED_XSS_UNSANITIZED_SVG_UPLOAD (HIGH)
      const svgUploadRegex = /(?:mimetype.*image\/svg\+xml|fileFilter.*\.svg|acceptedFiles.*\.svg|mime.*image\/svg\+xml|['"]image\/svg\+xml['"])/i;
      if (svgUploadRegex.test(line)) {
        const hasSvgSanitizer = /(?:DOMPurify|sanitize|attachment|Content-Disposition)/i.test(content);
        if (!hasSvgSanitizer && /(?:multer|upload|fileFilter|storage|mimetype)/i.test(content)) {
          addFinding({
            id: 'RULE_STORED_XSS_UNSANITIZED_SVG_UPLOAD',
            pilar: 7,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Regra de upload aceita formato SVG (image/svg+xml) sem sanitização contra tags <script> nem imposição de header attachment (Stored XSS).',
            evidence: line,
            remediation: 'Sanitize o conteúdo do SVG com DOMPurify no upload ou force o cabeçalho Content-Disposition: attachment ao servir o arquivo.'
          });
        }
      }

      // 3C. RULE_UNPROTECTED_FILE_DOWNLOAD_ROUTE (HIGH)
      const fileDownloadRouteRegex = /(?:\.get)\s*\(\s*['"]\/(?:api\/)?(?:attachments?|files?|downloads?|uploads?|documents?|anexos?)\/(?::[a-zA-Z0-9_]+|\*)/i;
      if (fileDownloadRouteRegex.test(line)) {
        const authMiddlewares = /(?:verifyToken|authenticate|ensureAuth|requireAuth|isAuth|jwtAuth|checkAuth|protect|authMiddleware|passport\.authenticate)/i;
        if (!authMiddlewares.test(line)) {
          addFinding({
            id: 'RULE_UNPROTECTED_FILE_DOWNLOAD_ROUTE',
            pilar: 7,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Rota de download de arquivos ou anexos registrada sem middleware de autenticação (Download Público Não Autorizado).',
            evidence: line,
            remediation: 'Proteja a rota de download aplicando middleware de autenticação (ex: verifyToken ou requireAuth).'
          });
        }
      }

      // 3D. RULE_JWT_MISSING_ALGORITHM_OPTION (MEDIUM)
      const jwtVerifySimple = /(?:jwt|jsonwebtoken)\.verify\s*\(\s*[^,)]+,\s*(?:[^,()]|\([^()]*\))+\s*\)/i;
      const jwtVerifyNoAlgo = /(?:jwt|jsonwebtoken)\.verify\s*\(\s*[^,]+,\s*(?:[^,()]|\([^()]*\))+,\s*\{(?!.*algorithms)[^}]*\}\s*\)/i;
      if ((jwtVerifySimple.test(line) || jwtVerifyNoAlgo.test(line)) && !line.includes('algorithms')) {
        addFinding({
          id: 'RULE_JWT_MISSING_ALGORITHM_OPTION',
          pilar: 5,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Chamada jwt.verify() sem especificar explicitamente a lista de algoritmos permitidos ({ algorithms: ["HS256"] }). Risco de confusão de algoritmo.',
          evidence: line,
          remediation: 'Forneça a opção explícita de algoritmos autorizados: jwt.verify(token, secret, { algorithms: ["HS256"] }).'
        });
      }

      // Pilar 5: JWT Fallback
      if (/process\.env\.JWT_SECRET\s*\|\|/.test(line)) {
        addFinding({
          id: 'JWT_SECRET_FALLBACK',
          pilar: 5,
          severity: 'CRITICAL',
          file,
          line: lineNum,
          message: 'Fallback inseguro para JWT_SECRET com valor default estático.',
          evidence: line,
          remediation: 'Falhe imediatamente se process.env.JWT_SECRET não estiver definido. Nunca use secret default.'
        });
      }

      // Pilar 3: CORS com origin '*' e credentials
      if (line.includes("origin: '*'") || line.includes('origin: "*"')) {
        if (content.includes('credentials: true')) {
          addFinding({
            id: 'CORS_WILDCARD_CREDENTIALS',
            pilar: 3,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'CORS configurado com origin wildcard (*) permitindo credentials: true (violação de política e RFC).',
            evidence: line,
            remediation: 'Especifique as origens permitidas explicitamente em uma lista branca.'
          });
        }
      }

      // Pilar 6: Senhas com MD5/SHA1
      if (/createHash\(['"](md5|sha1)['"]\)/i.test(line) && /pass|senha/i.test(line)) {
        addFinding({
          id: 'WEAK_PASSWORD_HASH',
          pilar: 6,
          severity: 'CRITICAL',
          file,
          line: lineNum,
          message: 'Uso de algoritmo de hash fraco (MD5/SHA1) para senhas.',
          evidence: line,
          remediation: 'Utilize bcrypt (custo >= 10) ou argon2 com salt automático.'
        });
      }

      // Pilar 9/15: XSS no Frontend
      if (line.includes('dangerouslySetInnerHTML') && !line.includes('DOMPurify')) {
        addFinding({
          id: 'DANGEROUS_HTML_WITHOUT_PURIFY',
          pilar: 15,
          severity: 'HIGH',
          file,
          line: lineNum,
          message: 'Uso de dangerouslySetInnerHTML sem sanitização com DOMPurify (Risco de XSS).',
          evidence: line,
          remediation: 'Sanitize o HTML antes da injeção usando DOMPurify.sanitize().'
        });
      }

      // Pilar 8: Vazamento de erro para o cliente
      if (/res\.(?:send|json)\s*\(\s*(?:err|error)\.(?:stack|message)\s*\)/.test(line)) {
        addFinding({
          id: 'ERROR_STACK_LEAK_IN_RESPONSE',
          pilar: 8,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Stack trace ou erro bruto retornado diretamente na resposta HTTP.',
          evidence: line,
          remediation: 'Retorne mensagens amigáveis e genéricas para o usuário; registre o stack trace apenas em logs protegidos.'
        });
      }

      // Pilar 18: Usuário Superadmin do Banco em código
      if (/(?:postgres:\/\/|mysql:\/\/|mongodb:\/\/)(?:root|sa|postgres):/i.test(line)) {
        addFinding({
          id: 'DB_SUPERUSER_CONNECTION',
          pilar: 18,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'String de conexão faz uso direto de superusuário de banco (root/postgres/sa).',
          evidence: line,
          remediation: 'Configure um usuário de aplicação com princípio do menor privilégio (SELECT, INSERT, UPDATE, DELETE apenas).'
        });
      }

      // Pilar 3: Ausência de Rate Limiting em rotas críticas de autenticação
      if (/(?:\.post|\.put)\s*\(\s*['"]\/(?:api\/)?(?:auth|login|signin|register|reset-password)['"]/i.test(line) && !isHttpClientCall(line)) {
        if (!content.includes('rateLimit') && !content.includes('limiter') && !content.includes('throttle')) {
          addFinding({
            id: 'MISSING_RATE_LIMIT_ON_AUTH',
            pilar: 3,
            severity: 'HIGH',
            file,
            line: lineNum,
            message: 'Rota de autenticação sensível sem middleware de limitação de taxa (Rate Limit) detectado.',
            evidence: line,
            remediation: 'Proteja contra ataques de força bruta adicionando middleware de rate-limiting (ex: express-rate-limit).'
          });
        }
      }

      // Pilar 12: Headers de Segurança / Helmet ausentes em servidores HTTP
      if ((line.includes('express()') || line.includes('createServer(')) && !content.includes('helmet') && !content.includes('Content-Security-Policy')) {
        addFinding({
          id: 'MISSING_SECURITY_HEADERS_HELMET',
          pilar: 12,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Servidor HTTP inicializado sem Helmet ou headers de segurança essenciais (CSP, HSTS, X-Content-Type-Options).',
          evidence: line,
          remediation: 'Instale e configure helmet(): app.use(helmet()) para aplicar CSP, HSTS e ocultar X-Powered-By.'
        });
      }

      // Pilar 4: Cookies & Sessões sem flags de segurança (HttpOnly / SameSite / Secure)
      if (/res\.cookie\s*\(/.test(line)) {
        const cookieWindow = lines.slice(idx, Math.min(lines.length, idx + 6)).join(' ');
        if (!/httpOnly\s*:\s*true/i.test(cookieWindow) || !/sameSite\s*:/i.test(cookieWindow)) {
          addFinding({
            id: 'COOKIE_INSECURE_FLAGS',
            pilar: 4,
            severity: 'MEDIUM',
            file,
            line: lineNum,
            message: 'Cookie emitido via res.cookie() sem as flags obrigatórias de proteção (httpOnly: true, sameSite, secure).',
            evidence: line,
            remediation: "Adicione { httpOnly: true, secure: true, sameSite: 'strict' } nas opções de res.cookie()."
          });
        }
      }

      // Pilar 9: Segurança Frontend (Tokens em localStorage, Reverse Tabnabbing e Vazamento de Env Público)
      if (/localStorage\.setItem\s*\(\s*['"](?:token|access_?token|refresh_?token|jwt|auth_?token|id_?token)['"]/i.test(line)) {
        addFinding({
          id: 'FRONTEND_TOKEN_IN_LOCALSTORAGE',
          pilar: 9,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Token de sessão/JWT armazenado em localStorage (vulnerável a roubo imediato via XSS).',
          evidence: line,
          remediation: 'Armazene tokens de sessão em cookies HttpOnly + Secure + SameSite ou em memória volátil.'
        });
      }

      const publicEnvSecretRegex = /(?:process\.env\.|import\.meta\.env\.|\b)(?:NEXT_PUBLIC_|VITE_|REACT_APP_)[A-Z0-9_]*(?:SECRET|PRIVATE_KEY|SERVICE_ROLE|DATABASE_URL|PASSWORD)\b/;
      if (publicEnvSecretRegex.test(line)) {
        addFinding({
          id: 'FRONTEND_PUBLIC_ENV_SECRET_LEAK',
          pilar: 9,
          severity: 'CRITICAL',
          file,
          line: lineNum,
          message: 'Chave privada ou segredo de servidor prefixado com variável pública de bundle frontend (NEXT_PUBLIC_ / VITE_ / REACT_APP_). Risco de exposição total no navegador.',
          evidence: line,
          remediation: 'Remova o prefixo público (NEXT_PUBLIC_ / VITE_ / REACT_APP_) e acesse o segredo exclusivamente no backend (Server Actions, Route Handlers ou API).'
        });
      }

      if (/<a\s+[^>]*target=["']_blank["']/i.test(line) && !/rel=["'][^"']*(?:noopener|noreferrer)/i.test(line)) {
        addFinding({
          id: 'FRONTEND_REVERSE_TABNABBING',
          pilar: 9,
          severity: 'LOW',
          file,
          line: lineNum,
          message: 'Link externo com target="_blank" sem atributo rel="noopener noreferrer" (Reverse Tabnabbing).',
          evidence: line,
          remediation: 'Adicione rel="noopener noreferrer" em todos os elementos com target="_blank".'
        });
      }

      // Pilar 12: IA / LLM Security — Prompt sem limite de tamanho ou truncamento (Unbounded Consumption / Prompt Injection)
      const llmCallRegex = /(?:chat\.completions\.create|models\.generateContent|messages\.create|generateText\s*\(|streamText\s*\()/;
      if (llmCallRegex.test(line)) {
        const takesUserInput = /req\.body|request\.json\s*\(/i.test(localWindow) || /req\.body|request\.json\s*\(/i.test(content);
        const hasLengthCap = /(?:\.max\s*\(|\.slice\s*\(|maxLength|\.substring\s*\(|max_tokens|maxOutputTokens)/i.test(localWindow);
        if (takesUserInput && !hasLengthCap) {
          addFinding({
            id: 'AI_UNBOUNDED_PROMPT_INPUT',
            pilar: 12,
            severity: 'MEDIUM',
            file,
            line: lineNum,
            message: 'Chamada a modelo LLM consome input de usuário (req.body) sem limite de caracteres (.max() / .slice()) ou teto de tokens (Risco de Denial of Wallet e Prompt Injection).',
            evidence: line,
            remediation: 'Valide o tamanho máximo do prompt com Zod (z.string().max(4000)) e defina max_tokens/maxOutputTokens na chamada ao modelo.'
          });
        }
      }

      // Pilar 11: Injeção de Comando / Execução Dinâmica (RCE)
      const cmdInjectionRegex = /(?:exec|execSync|spawn|spawnSync)\s*\(\s*(?:`[^`]*\$\{\s*req\.|[^)]*\+\s*req\.(?:body|query|params))/i;
      const evalInjectionRegex = /\beval\s*\(\s*(?:req\.(?:body|query|params)|`[^`]*\$\{\s*req\.)/i;
      if (cmdInjectionRegex.test(line) || evalInjectionRegex.test(line)) {
        addFinding({
          id: 'COMMAND_INJECTION_RISK',
          pilar: 11,
          severity: 'CRITICAL',
          file,
          line: lineNum,
          message: 'Execução de comando de sistema ou eval() interpolando parâmetros diretamente da requisição HTTP (Command Injection / RCE).',
          evidence: line,
          remediation: 'Jamais concatene inputs de usuário em comandos de shell. Use execFile com argumentos parametrizados em array e whitelist estrita.'
        });
      }

      // Pilar 17: Vazamento de Dados Sensíveis / PII em Logs (LGPD)
      const sensitiveLogRegex = /(?:console\.(?:log|info|debug|warn|error)|logger\.(?:info|debug|warn|error))\s*\([^)]*(?:req\.body\.(?:password|senha|cvv|creditCard|cardNumber|cpf|token)|user\.(?:password|senha)|passwordHash)/i;
      if (sensitiveLogRegex.test(line)) {
        addFinding({
          id: 'SENSITIVE_DATA_IN_LOGS',
          pilar: 17,
          severity: 'MEDIUM',
          file,
          line: lineNum,
          message: 'Impressão de credenciais, senhas ou dados sensíveis (PII/LGPD) diretamente em logs de aplicação.',
          evidence: line,
          remediation: 'Remova campos sensíveis (password, token, CPF, cartão) antes de registrar objetos em logs.'
        });
      }

    });
  } catch (e) {}
}

// Pilar 13: Supply Chain, CVEs & Dependências (package.json + package-lock.json + npm audit)
function parseSemver(verStr) {
  if (!verStr || typeof verStr !== 'string') return null;
  const cleaned = verStr.trim().replace(/^[~^>=<v\s]+/, '');
  const m = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

// ---------------------------------------------------------------------------
// Leitura de lockfiles (npm / pnpm / yarn) — sem dependências externas.
// Retorna Map<nomeDoPacote, string[] de versões instaladas>.
// ---------------------------------------------------------------------------
let lockfileIndexCache = null;
function loadLockfileIndex(baseDir) {
  if (lockfileIndexCache) return lockfileIndexCache;
  const index = { source: null, direct: new Map(), all: new Map() };
  const add = (map, name, version) => {
    if (!name || !version || !/^\d+\.\d+\.\d+/.test(version)) return;
    if (!map.has(name)) map.set(name, []);
    if (!map.get(name).includes(version)) map.get(name).push(version);
  };

  const npmLock = path.join(baseDir, 'package-lock.json');
  const pnpmLock = path.join(baseDir, 'pnpm-lock.yaml');
  const yarnLock = path.join(baseDir, 'yarn.lock');

  try {
    if (fs.existsSync(npmLock)) {
      index.source = 'package-lock.json';
      const lock = JSON.parse(fs.readFileSync(npmLock, 'utf-8'));
      if (lock.packages) {
        for (const [key, meta] of Object.entries(lock.packages)) {
          if (!key || !meta || !meta.version) continue;
          const name = key.replace(/^.*node_modules\//, '');
          add(index.all, name, meta.version);
          // Dependência direta = node_modules/<nome> no topo (sem aninhamento)
          if (/^node_modules\/(?:@[^/]+\/)?[^/]+$/.test(key)) add(index.direct, name, meta.version);
        }
      } else if (lock.dependencies) {
        for (const [name, meta] of Object.entries(lock.dependencies)) {
          if (meta && meta.version) { add(index.all, name, meta.version); add(index.direct, name, meta.version); }
        }
      }
    } else if (fs.existsSync(pnpmLock)) {
      index.source = 'pnpm-lock.yaml';
      const raw = fs.readFileSync(pnpmLock, 'utf-8');
      // Chaves de pacotes: "/axios@1.7.9:" (v6) | "axios@1.7.9:" (v9) | "/@scope/pkg@1.2.3(peer):"
      const keyRx = /^\s{2}['"]?\/?((?:@[^@/\s'"]+\/)?[^@/\s'"]+)@(\d+\.\d+\.\d+[^:('"\s]*)/gm;
      let m;
      while ((m = keyRx.exec(raw)) !== null) add(index.all, m[1], m[2]);
      // Importers (v6+): "      axios:\n        specifier: ^1.5.0\n        version: 1.7.9"
      const importerRx = /^\s{6}['"]?((?:@[^\s'":]+\/)?[^\s'":]+)['"]?:\s*\n\s{8}specifier:[^\n]*\n\s{8}version:\s*['"]?(\d+\.\d+\.\d+)/gm;
      while ((m = importerRx.exec(raw)) !== null) add(index.direct, m[1], m[2]);
    } else if (fs.existsSync(yarnLock)) {
      index.source = 'yarn.lock';
      const raw = fs.readFileSync(yarnLock, 'utf-8');
      // Blocos: '"axios@^1.5.0", "axios@^1.6.0":' seguido de '  version "1.7.9"' (v1) ou '  version: 1.7.9' (berry)
      const blockRx = /^"?((?:@[^@\s"]+\/)?[^@\s",]+)@[^\n]*:\s*\n(?:\s{2}[^\n]*\n)*?\s{2}version:?\s+"?(\d+\.\d+\.\d+[^"\s]*)"?/gm;
      let m;
      while ((m = blockRx.exec(raw)) !== null) { add(index.all, m[1], m[2]); add(index.direct, m[1], m[2]); }
    }
  } catch {
    // Lockfile corrompido: segue sem versões resolvidas
  }

  lockfileIndexCache = index;
  return index;
}

/** Versão instalada mais baixa do pacote (abordagem conservadora: qualquer cópia vulnerável é risco). */
function resolveInstalledVersion(baseDir, depName) {
  const index = loadLockfileIndex(baseDir);
  const versions = index.direct.get(depName) || index.all.get(depName);
  if (!versions || versions.length === 0) return null;
  return versions
    .slice()
    .sort((a, b) => {
      const pa = parseSemver(a); const pb = parseSemver(b);
      if (!pa || !pb) return 0;
      return isSemverLess(pa, pb) ? -1 : isSemverLess(pb, pa) ? 1 : 0;
    })[0];
}

function isSemverLess(verTuple, targetTuple) {
  for (let i = 0; i < 3; i++) {
    if (verTuple[i] < targetTuple[i]) return true;
    if (verTuple[i] > targetTuple[i]) return false;
  }
  return false;
}

const KNOWN_CVE_ADVISORIES = [
  {
    pkg: 'next',
    cve: 'CVE-2025-29927',
    severity: 'CRITICAL',
    patched: '^15.2.3',
    isVulnerable: (v) =>
      isSemverLess(v, [14, 2, 25]) || (v[0] === 15 && isSemverLess(v, [15, 2, 3])),
    description: 'Bypass crítico de autenticação e autorização em Middleware do Next.js via cabeçalho x-middleware-subrequest.',
    remediation: 'Atualize imediatamente o Next.js para >= 14.2.25 (v14) ou >= 15.2.3 (v15) e bloqueie x-middleware-subrequest no reverse proxy.'
  },
  {
    pkg: 'axios',
    cve: 'CVE-2024-39338 / CVE-2023-45857',
    severity: 'HIGH',
    patched: '^1.7.4',
    isVulnerable: (v) => isSemverLess(v, [1, 7, 4]),
    description: 'Versão do Axios vulnerável a Server-Side Request Forgery (SSRF) e exposição acidental de cabeçalho XSRF-TOKEN.',
    remediation: 'Atualize o pacote axios para >= 1.7.4 (npm install axios@latest).'
  },
  {
    pkg: 'jsonwebtoken',
    cve: 'CVE-2022-23529 / CVE-2022-23539',
    severity: 'CRITICAL',
    patched: '^9.0.2',
    isVulnerable: (v) => isSemverLess(v, [9, 0, 0]),
    description: 'Versão legada do jsonwebtoken (< 9.0.0) suscetível a Remote Code Execution (RCE) e confusão de chave/algoritmo.',
    remediation: 'Atualize jsonwebtoken para >= 9.0.2 (npm install jsonwebtoken@latest).'
  },
  {
    pkg: 'express',
    cve: 'CVE-2024-29041 / CVE-2024-45590',
    severity: 'HIGH',
    patched: '^4.21.1',
    isVulnerable: (v) => isSemverLess(v, [4, 19, 2]),
    description: 'Versão do Express (< 4.19.2) vulnerável a Open Redirect em res.location/res.redirect e DoS via body-parser.',
    remediation: 'Atualize express para >= 4.21.1 (npm install express@latest).'
  },
  {
    pkg: 'ws',
    cve: 'CVE-2024-37890',
    severity: 'HIGH',
    patched: '^8.17.1',
    isVulnerable: (v) => isSemverLess(v, [8, 17, 1]),
    description: 'Servidor WebSocket (ws < 8.17.1) vulnerável a Denial of Service (crash do processo Node) via headers HTTP excedentes.',
    remediation: 'Atualize ws para >= 8.17.1 (npm install ws@latest).'
  },
  {
    pkg: 'lodash',
    cve: 'CVE-2021-23337 / CVE-2020-8203',
    severity: 'HIGH',
    patched: '^4.17.21',
    isVulnerable: (v) => isSemverLess(v, [4, 17, 21]),
    description: 'Versão do lodash (< 4.17.21) vulnerável a Command Injection via _.template e Prototype Pollution.',
    remediation: 'Atualize lodash para >= 4.17.21 (npm install lodash@latest).'
  },
  {
    pkg: 'crypto-js',
    cve: 'CVE-2023-46233',
    severity: 'HIGH',
    patched: '^4.2.0',
    isVulnerable: (v) => isSemverLess(v, [4, 2, 0]),
    description: 'crypto-js (< 4.2.0) utiliza PBKDF2 enfraquecido (1.000x mais fácil de quebrar por força bruta com SHA1/1 iteração).',
    remediation: 'Atualize crypto-js para >= 4.2.0 ou migre para o módulo nativo node:crypto.'
  },
  {
    pkg: 'multer',
    cve: 'CVE-2022-24434',
    severity: 'HIGH',
    patched: '^1.4.5-lts.1',
    isVulnerable: (v) => isSemverLess(v, [1, 4, 4]),
    description: 'multer (< 1.4.4-lts.1) vulnerável a Denial of Service no parser multipart.',
    remediation: 'Atualize multer para >= 1.4.5-lts.1.'
  },
  {
    pkg: 'minimist',
    cve: 'CVE-2021-44906',
    severity: 'HIGH',
    patched: '^1.2.8',
    isVulnerable: (v) => isSemverLess(v, [1, 2, 6]),
    description: 'minimist (< 1.2.6) vulnerável a Prototype Pollution.',
    remediation: 'Atualize minimist para >= 1.2.8.'
  },
  {
    pkg: 'vm2',
    cve: 'CVE-2023-37466 / CVE-2023-37903',
    severity: 'CRITICAL',
    patched: null,
    isVulnerable: () => true,
    description: 'Pacote vm2 está descontinuado e possui falhas críticas não corrigidas de Sandbox Escape (RCE no host Node.js).',
    remediation: 'Remova vm2 imediatamente e substitua por isolated-vm ou containers/processos isolados.'
  }
];

if (!selectedPilares || selectedPilares.includes(13)) {
  const pkgJsonPath = path.join(projectDir, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const rawPkg = fs.readFileSync(pkgJsonPath, 'utf-8');
      const pkgLines = rawPkg.split('\n');
      const pkg = JSON.parse(rawPkg);
      const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };

      const findDepLine = (depName) => {
        const idx = pkgLines.findIndex((l) => l.includes(`"${depName}"`));
        return idx >= 0 ? idx + 1 : 1;
      };

      for (const [depName, depVer] of Object.entries(allDeps)) {
        const lineNum = findDepLine(depName);
        if (depVer === '*' || depVer === 'latest') {
          addFinding({
            id: 'SUPPLY_CHAIN_UNPINNED_DEPENDENCY',
            pilar: 13,
            severity: 'MEDIUM',
            file: pkgJsonPath,
            line: lineNum,
            message: `Dependência "${depName}" declarada com versão irrestrita ("${depVer}"), expondo o build a ataques de Supply Chain.`,
            evidence: `"${depName}": "${depVer}"`,
            remediation: 'Fixe versões semânticas explícitas no package.json e mantenha o lockfile versionado.',
            pkg: depName
          });
        }

        // Radar Offline Instantâneo de CVEs Conhecidos
        // Prioriza a versão REALMENTE instalada (lockfile); sem lockfile, usa o mínimo do range
        // e rebaixa a severidade para MEDIUM ("possível"), evitando bloquear o pipeline por falso positivo.
        const advisory = KNOWN_CVE_ADVISORIES.find((a) => a.pkg === depName);
        if (advisory) {
          const installedVer = resolveInstalledVersion(projectDir, depName);
          const parsedVer = parseSemver(installedVer || String(depVer));
          const isDeprecatedPkg = advisory.patched === null;
          if (isDeprecatedPkg || (parsedVer && advisory.isVulnerable(parsedVer))) {
            const confirmed = Boolean(installedVer) || isDeprecatedPkg;
            const versionLabel = installedVer ? `instalado ${installedVer}` : `range ${depVer}, sem lockfile`;
            addFinding({
              id: 'SUPPLY_CHAIN_KNOWN_CVE',
              pilar: 13,
              severity: confirmed ? advisory.severity : 'MEDIUM',
              file: pkgJsonPath,
              line: lineNum,
              message: `[${advisory.cve}] ${confirmed ? '' : '(Possível — versão mínima do range) '}Pacote "${depName}" (${versionLabel}): ${advisory.description}`,
              evidence: `"${depName}": "${depVer}"${installedVer ? ` (lock: ${installedVer})` : ''}`,
              remediation: advisory.remediation,
              fingerprintKey: `radar:${depName}@${installedVer || depVer}|${advisory.cve}`,
              pkg: depName
            });
          }
        }
      }

      const scripts = pkg.scripts || {};
      for (const [hookName, scriptCmd] of Object.entries(scripts)) {
        if (/^(?:preinstall|install|postinstall)$/.test(hookName) && /(?:curl|wget|nc\s|bash\s+-c|powershell.*IEX|Invoke-Expression)/i.test(String(scriptCmd))) {
          addFinding({
            id: 'SUPPLY_CHAIN_SUSPICIOUS_LIFECYCLE',
            pilar: 13,
            severity: 'HIGH',
            file: pkgJsonPath,
            line: findDepLine(hookName),
            message: `Script de ciclo de vida "${hookName}" executa download ou shell remoto durante a instalação de pacotes.`,
            evidence: `"${hookName}": "${scriptCmd}"`,
            remediation: 'Audite e remova downloads arbitrários de binários/scripts em hooks de preinstall/postinstall.'
          });
        }
      }

      // Verifica presença de Lockfile quando há dependencies de produção
      const prodDepsCount = Object.keys(pkg.dependencies || {}).length;
      if (prodDepsCount > 0) {
        const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock'];
        const hasLockfile = lockfiles.some((lf) => fs.existsSync(path.join(projectDir, lf)));
        if (!hasLockfile) {
          addFinding({
            id: 'SUPPLY_CHAIN_MISSING_LOCKFILE',
            pilar: 13,
            severity: 'LOW',
            file: pkgJsonPath,
            line: 1,
            message: 'package.json declara dependências de produção mas não há lockfile (package-lock.json / pnpm-lock.yaml / yarn.lock) no projeto.',
            evidence: `${prodDepsCount} dependência(s) sem lockfile`,
            remediation: 'Gere e versione o lockfile para garantir builds determinísticos e auditoria de árvore transitiva.'
          });
        }
      }

      // Camada 2: Scanner Real de Advisories via npm audit --json (quando package-lock.json está presente)
      const pkgLockPath = path.join(projectDir, 'package-lock.json');
      if (fs.existsSync(pkgLockPath) && !args.includes('--no-npm-audit')) {
        let npmAuditRaw = '';
        try {
          npmAuditRaw = execSync('npm audit --json --audit-level=high', {
            cwd: projectDir,
            stdio: 'pipe',
            timeout: 4500
          }).toString();
        } catch (auditErr) {
          npmAuditRaw = auditErr.stdout ? auditErr.stdout.toString() : '';
        }
        if (npmAuditRaw) {
          try {
            const auditJson = JSON.parse(npmAuditRaw);
            const vulns = auditJson.vulnerabilities || {};
            for (const [pkgName, info] of Object.entries(vulns)) {
              const sev = String(info.severity || '').toUpperCase();
              if (sev !== 'CRITICAL' && sev !== 'HIGH') continue;
              // Evita duplicar se já foi reportado pelo radar direto no package.json
              if (findings.some((f) => f.id === 'SUPPLY_CHAIN_KNOWN_CVE' && f.message.includes(`"${pkgName}"`))) continue;

              const viaObjects = (info.via || []).filter((v) => typeof v === 'object' && v !== null);
              const firstVia = viaObjects[0] || {};
              const advisoryTitle = firstVia.title || `Vulnerabilidade ${sev} na árvore de dependências`;
              const advisoryUrl = firstVia.url || '';
              const fixCmd = info.fixAvailable
                ? 'Execute `npm audit fix` para atualizar para uma versão corrigida.'
                : `Atualize "${pkgName}" manualmente ou substitua a dependência afetada.`;

              // Todos os achados do npm audit apontam para a linha 1 do lockfile: a chave usa pacote + advisories
              const viaKey = viaObjects.map((v) => String(v.url || v.source || v.title || '')).filter(Boolean).sort().join(',');
              addFinding({
                id: 'SUPPLY_CHAIN_NPM_AUDIT_CVE',
                pilar: 13,
                severity: sev,
                file: pkgLockPath,
                line: 1,
                message: `[npm audit] Pacote "${pkgName}" (${info.range || '*'}): ${advisoryTitle}${advisoryUrl ? ` (${advisoryUrl})` : ''}`,
                evidence: `${pkgName}@${info.range || 'instalado'}`,
                remediation: fixCmd,
                fingerprintKey: `npm-audit:${pkgName}@${info.range || ''}|${viaKey}`
              });
            }
          } catch {}
        }
      }

      // Camada 3 (opt-in): Consulta online OSV.dev (--online) sobre TODA a árvore do lockfile.
      // Envia somente nome+versão dos pacotes. Sem rede/timeout -> segue com o radar offline.
      if (core.parseCommonArgs(args).online) {
        const lockIndex = loadLockfileIndex(projectDir);
        const queryPackages = [];
        for (const [name, versions] of lockIndex.all.entries()) {
          versions.forEach((version) => queryPackages.push({ name, version }));
        }
        if (queryPackages.length > 0) {
          let osvOut = '';
          try {
            osvOut = execFileSync(process.execPath, [path.join(__dirname, 'lib', 'osv-query.js')], {
              input: JSON.stringify({ packages: queryPackages }),
              timeout: 15000,
              stdio: ['pipe', 'pipe', 'ignore']
            }).toString();
          } catch (osvErr) {
            osvOut = osvErr.stdout ? osvErr.stdout.toString() : '';
          }
          let osvJson = null;
          try { osvJson = JSON.parse(osvOut); } catch { osvJson = null; }
          if (!osvJson || osvJson.error) {
            if (!isJsonOutput && !isSarifOutput) {
              console.warn(`⚠️  OSV.dev indisponível (${osvJson && osvJson.error ? osvJson.error : 'sem resposta'}). Usando apenas o radar offline.`);
            }
          } else {
            for (const hit of osvJson.results || []) {
              const alreadyReported = findings.some(
                (f) => /^SUPPLY_CHAIN_(?:KNOWN_CVE|NPM_AUDIT_CVE)$/.test(f.id) && f.message.includes(`"${hit.name}"`)
              );
              if (alreadyReported) continue;
              const rank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
              const worst = hit.vulns.reduce((acc, v) => (rank[v.severity] > rank[acc] ? v.severity : acc), 'LOW');
              const ids = hit.vulns.map((v) => [v.id, ...(v.aliases || []).filter((a) => a.startsWith('CVE-'))].join('/')).slice(0, 4);
              const summary = (hit.vulns.find((v) => v.summary) || {}).summary || 'Vulnerabilidade conhecida no OSV.dev';
              addFinding({
                id: 'SUPPLY_CHAIN_OSV_CVE',
                pilar: 13,
                severity: worst,
                file: path.join(projectDir, lockIndex.source || 'package.json'),
                line: 1,
                message: `[OSV.dev ${ids.join(', ')}] Pacote "${hit.name}" (instalado ${hit.version}): ${summary}`,
                evidence: `${hit.name}@${hit.version}`,
                remediation: `Atualize "${hit.name}" para uma versão corrigida (veja https://osv.dev/vulnerability/${hit.vulns[0].id}).`,
                fingerprintKey: `osv:${hit.name}@${hit.version}|${hit.vulns.map((v) => v.id).sort().join(',')}`
              });
            }
          }
        }
      }
    } catch (e) {}
  }
}

// 🚨 [Pilar 12]: Desktop IPC & Content Security Policy (RULE_TAURI_IPC_UNRESTRICTED_CSP)
if (!selectedPilares || selectedPilares.includes(12)) {
  const tauriConfigFiles = allFiles.filter((f) => /tauri\.(?:.+)?conf\.json$/i.test(path.basename(f)));
  for (const tauriFile of tauriConfigFiles) {
    try {
      const rawContent = fs.readFileSync(tauriFile, 'utf-8');
      const tauriJson = JSON.parse(rawContent);

      let cspValue = null;
      if (tauriJson.app && tauriJson.app.security) {
        cspValue = tauriJson.app.security.csp;
      } else if (tauriJson.tauri && tauriJson.tauri.security) {
        cspValue = tauriJson.tauri.security.csp;
      }

      const isCspUnrestricted = cspValue === null || cspValue === '' || /"csp"\s*:\s*null/i.test(rawContent);

      let hasShellAccess = false;
      if (tauriJson.tauri && tauriJson.tauri.allowlist) {
        if (tauriJson.tauri.allowlist.shell || tauriJson.tauri.allowlist.all) {
          hasShellAccess = true;
        }
      }
      if (/shell:default|shell:allow-execute|"open"\s*:\s*true/i.test(rawContent)) {
        hasShellAccess = true;
      }

      const capabilitiesDir = path.join(path.dirname(tauriFile), 'capabilities');
      if (fs.existsSync(capabilitiesDir)) {
        const capFiles = fs.readdirSync(capabilitiesDir).filter((f) => f.endsWith('.json'));
        for (const capFile of capFiles) {
          const capContent = fs.readFileSync(path.join(capabilitiesDir, capFile), 'utf-8');
          if (/shell:default|shell:allow-execute/i.test(capContent)) {
            hasShellAccess = true;
            break;
          }
        }
      }

      if (isCspUnrestricted && hasShellAccess) {
        const lines = rawContent.split('\n');
        const cspLineIdx = lines.findIndex((l) => /"csp"\s*:\s*null/i.test(l));
        addFinding({
          id: 'RULE_TAURI_IPC_UNRESTRICTED_CSP',
          pilar: 12,
          severity: 'HIGH',
          file: tauriFile,
          line: cspLineIdx >= 0 ? cspLineIdx + 1 : 1,
          message: 'Configuração do Tauri combina Content Security Policy nula/irrestrita ("csp": null) com permissões ativas de shell (shell:default ou execute). Risco crítico de Execução Remota de Código (RCE).',
          evidence: cspLineIdx >= 0 ? lines[cspLineIdx].trim() : '"csp": null',
          remediation: 'Defina uma Content Security Policy (CSP) rigorosa no tauri.conf.json e restrinja as permissões de shell exclusivamente para escopos controlados e binários pré-validados.'
        });
      }
    } catch (e) {}
  }
}

// 4. Autofix (se ativado via --fix / --autofix, ou simulação --dry-run) ANTES da consolidação do relatório
// Por padrão a ferramenta é somente-leitura. Quando --fix é usado sem --dry-run, cria backup .bak antes de gravar.
const fixedFiles = new Set();
const backupFiles = new Set();
const plannedFixes = [];
const appliedFixes = [];
const initialFindings = findings.length;

// Correções de uma linha: recebem a linha (e o contexto) e devolvem a linha nova; o achado só sai se `isResolved` confirmar
const JWT_ARG = '(?:[^,()]|\\([^()]*\\))+';
const LINE_FIXES = {
  FRONTEND_REVERSE_TABNABBING: {
    action: 'Adicionado rel="noopener noreferrer".',
    fix: (line) => (/\brel\s*=/i.test(line) ? line : line.replace(/target=(["'])_blank\1/i, (m) => `${m} rel="noopener noreferrer"`)),
    isResolved: (line) => /rel=["'][^"']*(?:noopener|noreferrer)/i.test(line)
  },
  COOKIE_INSECURE_FLAGS: {
    action: "Adicionadas as flags httpOnly, sameSite: 'strict' e secure.",
    fix: (line) => line.replace(/(res\.cookie\([^,]+,[^,]+,\s*\{)([^}]*)(\})/g, (match, p1, p2, p3) => {
      let opts = p2.trim();
      if (!opts.includes('httpOnly')) opts += (opts ? ', ' : '') + 'httpOnly: true';
      if (!opts.includes('sameSite')) opts += (opts ? ', ' : '') + "sameSite: 'strict'";
      if (!opts.includes('secure')) opts += (opts ? ', ' : '') + 'secure: true';
      return `${p1} ${opts} ${p3}`;
    }),
    isResolved: (line) => /httpOnly\s*:\s*true/i.test(line) && /sameSite\s*:/i.test(line)
  },
  RULE_JWT_MISSING_ALGORITHM_OPTION: {
    action: "Adicionado algorithms: ['HS256'] em jwt.verify().",
    fix: (line, { content }) => {
      // Com chave pública (RS/ES/PS/EdDSA, JWKS), fixar HS256 quebraria o login: fica para revisão manual
      if (/\b(?:RS|ES|PS)(?:256|384|512)\b|EdDSA|jwks|public_?key|BEGIN (?:RSA |EC )?PUBLIC|\.pem\b|\.pub\b|getKey/i.test(content)) return line;
      const simple = new RegExp(`((?:jwt|jsonwebtoken)\\.verify\\s*\\(\\s*[^,)]+,\\s*${JWT_ARG}?)(\\s*\\))`, 'i');
      const withOptions = new RegExp(`((?:jwt|jsonwebtoken)\\.verify\\s*\\(\\s*[^,]+,\\s*${JWT_ARG},\\s*\\{)([^}]*)(\\}\\s*\\))`, 'i');
      if (withOptions.test(line)) {
        return line.replace(withOptions, (match, p1, p2, p3) => `${p1} ${p2.trim() ? `${p2.trim().replace(/,$/, '')}, ` : ''}algorithms: ['HS256'] ${p3}`);
      }
      return line.replace(simple, "$1, { algorithms: ['HS256'] }$2");
    },
    isResolved: (line) => /\balgorithms\s*:/.test(line)
  },
  CORS_WILDCARD_CREDENTIALS: {
    action: 'origin: "*" trocado por process.env.CORS_ORIGIN || false. Defina CORS_ORIGIN no ambiente.',
    fix: (line) => line.replace(/origin\s*:\s*(['"])\*\1/, 'origin: process.env.CORS_ORIGIN || false'),
    isResolved: (line) => !/origin\s*:\s*(['"])\*\1/.test(line)
  },
  JWT_SECRET_FALLBACK: {
    action: 'Removido o valor padrão de JWT_SECRET. Defina JWT_SECRET no ambiente.',
    fix: (line, { file }) => line.replace(/(process\.env\.JWT_SECRET)\s*\|\|\s*(?:'[^']*'|"[^"]*"|`[^`$]*`)/g, /\.tsx?$/i.test(file) ? '($1 as string)' : '$1'),
    isResolved: (line) => !/process\.env\.JWT_SECRET\s*\|\|/.test(line)
  },
  ERROR_STACK_LEAK_IN_RESPONSE: {
    action: 'Resposta com err.stack/err.message trocada por mensagem genérica.',
    fix: (line) => line.replace(/res\.(?:send|json)\s*\(\s*(?:err|error)\.(?:stack|message)\s*\)/g, "res.json({ error: 'Internal Server Error' })"),
    isResolved: (line) => !/res\.(?:send|json)\s*\(\s*(?:err|error)\.(?:stack|message)\s*\)/.test(line)
  }
};

if ((shouldFix || isDryRun) && findings.length > 0) {
  const fixableRuleIds = new Set([...Object.keys(LINE_FIXES), 'SUPPLY_CHAIN_KNOWN_CVE', 'SUPPLY_CHAIN_UNPINNED_DEPENDENCY']);
  const installCommandByLockfile = { 'package-lock.json': 'npm install', 'pnpm-lock.yaml': 'pnpm install', 'yarn.lock': 'yarn install' };

  // Agrupa por arquivo os índices dos achados corrigíveis
  const fixableByFile = new Map();
  findings.forEach((f, idx) => {
    if (!fixableRuleIds.has(f.id)) return;
    if (!fixableByFile.has(f.file)) fixableByFile.set(f.file, []);
    fixableByFile.get(f.file).push(idx);
  });

  const fixedIndexes = new Set();
  for (const [relFile, indexes] of fixableByFile.entries()) {
    const absFile = path.resolve(projectDir, relFile);
    if (!fs.existsSync(absFile)) continue;
    try {
      const original = fs.readFileSync(absFile, 'utf-8');
      let updated = original;
      const fixedHere = [];
      const actionsHere = [];
      const remediationUpdates = [];

      if (path.basename(absFile) === 'package.json') {
        // Fix 3: CVE conhecido -> atualiza só o range do pacote do achado para a versão mínima segura
        const pkgObj = JSON.parse(original);
        let pkgChanged = false;
        for (const idx of indexes) {
          const f = findings[idx];
          if (f.id === 'SUPPLY_CHAIN_UNPINNED_DEPENDENCY' && f.pkg) {
            // Fixa "*"/"latest" na versão que o lockfile já instala; sem lockfile não há versão para escolher
            const installed = resolveInstalledVersion(projectDir, f.pkg);
            if (!installed) continue;
            let pinned = false;
            for (const section of ['dependencies', 'devDependencies']) {
              if (!pkgObj[section] || !['*', 'latest'].includes(pkgObj[section][f.pkg])) continue;
              pkgObj[section][f.pkg] = `^${installed}`;
              pinned = true;
            }
            if (pinned) {
              pkgChanged = true;
              fixedHere.push(idx);
              actionsHere.push({ id: f.id, file: relFile, line: f.line, action: `"${f.pkg}" fixado em ^${installed}, a versão do lockfile.` });
            }
            continue;
          }
          if (f.id !== 'SUPPLY_CHAIN_KNOWN_CVE' || !f.pkg) continue;
          const adv = KNOWN_CVE_ADVISORIES.find((a) => a.pkg === f.pkg);
          if (!adv || !adv.patched) continue; // ex.: vm2 não tem versão corrigida e continua no relatório
          let rangeChanged = false;
          let rangeIsPatched = false;
          for (const section of ['dependencies', 'devDependencies']) {
            if (!pkgObj[section] || !pkgObj[section][f.pkg]) continue;
            if (pkgObj[section][f.pkg] !== adv.patched) {
              pkgObj[section][f.pkg] = adv.patched;
              rangeChanged = true;
            }
            rangeIsPatched = true;
          }
          if (!rangeIsPatched) continue;
          if (rangeChanged) {
            pkgChanged = true;
            actionsHere.push({ id: f.id, file: relFile, line: f.line, action: `Range de "${f.pkg}" atualizado para ${adv.patched}.` });
          }
          if (resolveInstalledVersion(projectDir, f.pkg)) {
            // O lockfile define a versão instalada: o alerta continua até ela ser segura
            const installCmd = installCommandByLockfile[loadLockfileIndex(projectDir).source] || 'npm install';
            remediationUpdates.push({
              idx,
              text: `Range atualizado para ${adv.patched} no package.json. Rode \`${installCmd}\` para atualizar o lockfile; o alerta continua até a versão instalada ser segura.`
            });
          } else if (rangeChanged) {
            fixedHere.push(idx); // sem lockfile, o range do package.json é a única fonte da versão
          }
        }
        if (pkgChanged) updated = JSON.stringify(pkgObj, null, 2) + '\n';
      } else {
        // LINE_FIXES: só na linha do achado, e só se a linha passa na
        // mesma checagem que gerou o achado (o \r de arquivos CRLF fica preservado em cada linha)
        const lines = original.split('\n');
        for (const idx of indexes) {
          const f = findings[idx];
          const lineIdx = (f.line || 1) - 1;
          if (lineIdx < 0 || lineIdx >= lines.length) continue;
          const before = lines[lineIdx];
          const fixer = LINE_FIXES[f.id];
          if (!fixer) continue;
          const after = fixer.fix(before, { file: relFile, content: original });
          const resolved = fixer.isResolved(after);
          if (resolved && after !== before) {
            lines[lineIdx] = after;
            fixedHere.push(idx);
            actionsHere.push({ id: f.id, file: relFile, line: f.line, action: fixer.action });
          }
        }
        updated = lines.join('\n');
      }

      if (updated !== original) {
        if (isDryRun) {
          plannedFixes.push({
            file: relFile,
            rules: fixedHere.map((idx) => findings[idx].id)
          });
        } else {
          if (!noBackup) {
            fs.writeFileSync(`${absFile}.bak`, original, 'utf-8');
            backupFiles.add(`${relFile}.bak`);
          }
          fs.writeFileSync(absFile, updated, 'utf-8');
          fixedFiles.add(relFile);
          appliedFixes.push(...actionsHere);
          fixedHere.forEach((idx) => fixedIndexes.add(idx));
          remediationUpdates.forEach(({ idx, text }) => { findings[idx].remediation = text; });
        }
      }
    } catch {
      // Arquivo ilegível ou JSON inválido: nada é corrigido e os achados continuam no relatório
    }
  }

  if (!isDryRun) {
    // Remove do relatório só os achados corrigidos de fato (de trás para frente)
    Array.from(fixedIndexes).sort((a, b) => b - a).forEach((idx) => findings.splice(idx, 1));
  }

  if (isDryRun && plannedFixes.length > 0 && !isJsonOutput && !isSarifOutput) {
    console.log(`🔍 [DRY-RUN] ${plannedFixes.length} arquivo(s) seriam corrigidos por --fix (nenhum arquivo modificado).\n`);
  } else if (fixedFiles.size > 0 && !isJsonOutput && !isSarifOutput) {
    console.log(`🔧 [AUTO-FIX] ${fixedFiles.size} arquivo(s) corrigidos automaticamente de forma segura ${noBackup ? '' : ' (backups .bak gerados)'}.\n`);
  }
}

// 5. Consolidação do Relatório
// Núcleo comum: --changed, supressão inline com motivo (Pilar 16 nunca), --baseline/--update-baseline e SARIF.
const processed = core.postProcess(findings, {
  projectDir,
  toolName: 'devsecops-audit',
  version: AUDIT_VERSION,
  argv: args,
  neverSuppress: (f) => f.pilar === 16
});
findings.length = 0;
findings.push(...processed.findings);

const criticalCount = findings.filter((f) => f.severity === 'CRITICAL').length;
const highCount = findings.filter((f) => f.severity === 'HIGH').length;
const mediumCount = findings.filter((f) => f.severity === 'MEDIUM').length;
const lowCount = findings.filter((f) => f.severity === 'LOW').length;

const isBlocked = criticalCount > 0 || highCount > 0;
const status = isBlocked ? 'BLOQUEADO' : (mediumCount > 0 ? 'AVISOS' : 'APROVADO');

// Relatório antes/depois em .code-map/. Nunca inclui trecho de regra que pode conter segredo.
function writeRemediationReport() {
  const cell = (text) => String(text || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const md = [
    '# 🛡️ Relatório de Correção de Segurança',
    '',
    `- **Projeto:** \`${path.basename(path.resolve(projectDir))}\``,
    `- **Data:** ${new Date().toISOString()}`,
    `- **Achados antes:** ${initialFindings}`,
    `- **Corrigidos automaticamente:** ${appliedFixes.length} em ${fixedFiles.size} arquivo(s)`,
    `- **Restantes:** ${findings.length} (${criticalCount} críticos, ${highCount} altos, ${mediumCount} médios, ${lowCount} baixos)`,
    `- **Status:** ${status}`,
    '',
    '## Correções aplicadas',
    ''
  ];
  if (appliedFixes.length === 0) md.push('Nenhuma correção automática foi aplicada.');
  else {
    md.push('| Regra | Local | O que mudou |', '| :--- | :--- | :--- |');
    appliedFixes.forEach((x) => md.push(`| \`${x.id}\` | \`${x.file}:${x.line || 1}\` | ${cell(x.action)} |`));
  }
  md.push('', '## Achados restantes', '');
  if (findings.length === 0) md.push('Nenhum achado restante.');
  else {
    md.push('| Severidade | Pilar | Regra | Local | O que fazer |', '| :--- | :--- | :--- | :--- | :--- |');
    findings.forEach((f) => md.push(`| ${f.severity} | P${f.pilar} | \`${f.id}\` | \`${f.file}:${f.line || 1}\` | ${cell(f.remediation)} |`));

    // Linhas com achado de segredo ficam fora de qualquer recorte, mesmo o de outra regra vizinha
    const secretLines = new Set(findings.filter((f) => f.pilar === 16 || SECRET_RULE_IDS.has(f.id)).map((f) => `${f.file}:${f.line}`));
    const withSnippet = findings.filter((f) => f.line && f.pilar !== 16 && !SECRET_RULE_IDS.has(f.id) && !/(?:^|[\\/])\.env/.test(f.file)).slice(0, 25);
    if (withSnippet.length > 0) md.push('', '### Trechos');
    for (const f of withSnippet) {
      const abs = path.resolve(projectDir, f.file);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      const src = fs.readFileSync(abs, 'utf-8').split(/\r?\n/);
      const start = Math.max(1, f.line - 6);
      const end = Math.min(src.length, f.line + 6);
      const snippet = [];
      for (let n = start; n <= end; n++) snippet.push(secretLines.has(`${f.file}:${n}`) ? '[linha omitida: pode conter segredo]' : src[n - 1].slice(0, 240));
      md.push('', `#### \`${f.file}:L${start}-L${end}\` — \`${f.id}\` (linha ${f.line})`, '', '````', ...snippet, '````');
    }
  }
  const outDir = path.join(projectDir, '.code-map');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'security-remediation-report.md'), md.join('\n') + '\n', 'utf-8');
}

let reportFile = null;
if ((shouldFix && !isDryRun) || args.includes('--report')) {
  try {
    writeRemediationReport();
    reportFile = '.code-map/security-remediation-report.md';
  } catch (err) {
    console.error(`⚠️  Não foi possível gravar o relatório de correção: ${err.message}`);
  }
}

const report = {
  version: AUDIT_VERSION,
  timestamp: new Date().toISOString(),
  summary: {
    initialFindings,
    totalFindings: findings.length,
    critical: criticalCount,
    high: highCount,
    medium: mediumCount,
    low: lowCount,
    autoFixedCount: appliedFixes.length,
    autoFixedFiles: Array.from(fixedFiles),
    backupFiles: Array.from(backupFiles),
    dryRun: isDryRun,
    plannedFixes,
    suppressedInline: processed.meta.suppressed.length,
    baselined: processed.meta.baselined,
    baselineUpdated: processed.meta.baselineUpdated,
    changedOnly: processed.meta.changedOnly,
    status,
    reportFile
  },
  appliedFixes,
  suppressions: processed.meta.suppressed,
  findings
};

if (isSarifOutput) {
  const sarif = processed.meta.sarif || core.toSarif(findings, { toolName: 'devsecops-audit', version: AUDIT_VERSION, projectDir });
  console.log(JSON.stringify(sarif, null, 2));
  process.exit(isBlocked ? 1 : 0);
}

if (isJsonOutput) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('===============================================================');
  console.log('🛡️  RELATÓRIO DE AUDITORIA DE SEGURANÇA (DEVSECOPS)');
  console.log('===============================================================\n');

  console.log(`📊 Status Geral: ${status === 'APROVADO' ? '✅ APROVADO' : (isBlocked ? '🛑 BLOQUEADO' : '⚠️  AVISOS')}`);
  console.log(`   - 🔴 Crítico: ${criticalCount}`);
  console.log(`   - 🟠 Alto:    ${highCount}`);
  console.log(`   - 🟡 Médio:   ${mediumCount}`);
  console.log(`   - 🟢 Baixo:   ${lowCount}`);
  console.log(`   - 📄 Total:   ${findings.length} achado(s)\n`);

  if (findings.length > 0) {
    console.log('---------------------------------------------------------------');
    console.log('🚨 ACHADOS DETECTADOS:');
    console.log('---------------------------------------------------------------');
    findings.forEach((f, idx) => {
      const badge = f.severity === 'CRITICAL' ? '🔴' : (f.severity === 'HIGH' ? '🟠' : (f.severity === 'MEDIUM' ? '🟡' : '🟢'));
      console.log(`\n[${idx + 1}] ${badge} ${f.severity} — [Pilar ${f.pilar}] ${f.id}`);
      console.log(`    Arquivo: ${f.file}:${f.line}`);
      console.log(`    Problema: ${f.message}`);
      if (f.evidence) console.log(`    Evidência: ${f.evidence}`);
      console.log(`    Remediação: ${f.remediation}`);
    });
  } else {
    console.log('✨ Nenhum achado de segurança detectado! O projeto está em conformidade.');
  }

  console.log('\n===============================================================\n');
}

// Exit code: 1 se houver Crítico/Alto bloqueante, 0 se tudo ok
process.exit(isBlocked ? 1 : 0);
