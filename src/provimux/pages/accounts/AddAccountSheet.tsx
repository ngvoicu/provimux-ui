import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronLeft } from '@/components/ui/icons';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { OAUTH_PROVIDERS } from '@/features/oauth/providers';
import {
  checkLoginProxyUrl,
  maskProxyUrl,
  shouldShowLoginProxyError,
} from '@/features/oauth/loginProxy';
import { keyIssuerLabel, serviceLabel } from './labels';
import { serviceById, type Service } from './services';
import { type NewKey } from './keyWrites';
import { ServiceIcon } from './ServiceIcon';
import { firstStep, stepOf, waysOf, type Start, type Step } from './addSteps';
import { AdvancedSettings } from './AdvancedSettings';
import { type KeyDraft } from './keySettings';
import { ServicePicker, WayChoices } from './AddAccountChoices';
import { KeyForm } from './AddKeyForm';
import styles from './AccountsPage.module.scss';

/** A sign-in flow a plugin adds (OAuth Login lists it the same way): a service of its own. */
export interface PluginFlow {
  id: string;
  title: string;
}

/** OAuth Login's proxy for new logins (its `useOAuthFlows` state). */
export interface LoginProxy {
  value: string;
  rejected: string | null;
  onChange: (value: string) => void;
}

export interface AddAccountSheetProps {
  open: boolean;
  /** A service to start on (the "+" of its group, or `?add=<service>`). */
  initialService: string | null;
  pluginFlows: readonly PluginFlow[];
  /** The configuration as read (new connections are named after what is there). */
  document: unknown;
  loginProxy: LoginProxy;
  onClose: () => void;
  /** Starts a sign-in flow (the add sheet closes; the sign-in dialog opens). */
  onSignIn: (flow: string, service: string) => void;
  /** OAuth Login's Vertex service account import. */
  onServiceAccount: () => void;
  /** OAuth Login's Sign in with ChatGPT binding. */
  onSiwc: () => void;
  /**
   * Resolves true when the key was written: with `settings` null as Accounts writes a key, else with AI
   * Providers' own save of the settings.
   */
  onAddKey: (service: string, input: NewKey, settings: KeyDraft | null) => Promise<boolean>;
  /** The server has self-refreshing key lists: the key's Advanced settings show the fixed-list switch. */
  keyListsShown?: boolean;
}

/**
 * Adding an account (design accounts-page.md, section 5): the service first, then how, when it has several
 * ways in (a subscription, an API key, a service account file, Sign in with ChatGPT). A subscription signs
 * in with OAuth Login's own flow; a key is pasted and written where AI Providers writes it. What else can
 * be set waits under "Advanced settings", closed.
 */
export function AddAccountSheet(props: AddAccountSheetProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>({ kind: 'service' });

  const start = (next: Step | Start, service: Service) => {
    if (next.kind === 'sign-in') props.onSignIn(next.flow, service.id);
    else if (next.kind === 'service-account') props.onServiceAccount();
    else if (next.kind === 'siwc') props.onSiwc();
    else setStep(next);
  };

  const choose = (id: string) => {
    const service = serviceById(id);
    if (!service) {
      props.onSignIn(id, `login:${id}`);
      return;
    }
    start(firstStep(service), service);
  };

  useEffect(() => {
    if (!props.open) return;
    const service = props.initialService ? serviceById(props.initialService) : undefined;
    const next = service ? firstStep(service) : null;
    // A service with one way that starts at once: show the services with it ready, rather than leave.
    setStep(next && 'service' in next ? next : { kind: 'service' });
  }, [props.open, props.initialService]);

  const back = () => setStep({ kind: 'service' });
  const title =
    step.kind === 'service'
      ? t('provimux.accounts.add_title')
      : step.kind === 'how'
        ? t('provimux.accounts.add_how', { service: serviceLabel(t, step.service) })
        : step.kind === 'site'
          ? t('provimux.accounts.add_site', { service: serviceLabel(t, step.service) })
          : serviceById(step.service)?.key?.custom
            ? t('provimux.accounts.add_key_heading_custom')
            : t('provimux.accounts.add_key_heading', { service: keyIssuerLabel(t, step.service) });
  const signsIn =
    step.kind === 'service' ||
    step.kind === 'site' ||
    (step.kind === 'how' && waysOf(serviceById(step.service)!).includes('sub'));

  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      size="md"
      viewKey={`${step.kind}:${'service' in step ? step.service : ''}`}
      eyebrow={step.kind === 'service' ? undefined : t('provimux.accounts.add_title')}
      title={title}
      description={step.kind === 'service' ? t('provimux.accounts.add_lede') : undefined}
    >
      {step.kind !== 'service' ? (
        <button type="button" className={styles.back} onClick={back}>
          <IconChevronLeft size={14} />
          {t('provimux.accounts.back')}
        </button>
      ) : null}

      {step.kind === 'service' ? (
        <ServicePicker pluginFlows={props.pluginFlows} onChoose={choose} />
      ) : null}

      {step.kind === 'how' ? (
        <WayChoices
          service={serviceById(step.service)!}
          onChoose={(way) => {
            const service = serviceById(step.service)!;
            start(stepOf(service, way), service);
          }}
        />
      ) : null}

      {step.kind === 'site' ? (
        <div className={styles.choices}>
          {serviceById(step.service)!.signIn.map((flow) => {
            const card = OAUTH_PROVIDERS.find((provider) => provider.id === flow);
            return (
              <button
                key={flow}
                type="button"
                className={styles.choice}
                onClick={() => props.onSignIn(flow, step.service)}
              >
                <ServiceIcon service={step.service} />
                <span className={styles.choiceText}>
                  <span className={styles.choiceTitle}>{card?.domain ?? flow}</span>
                  <span className={styles.choiceCaption}>
                    {card?.sponsor ? t(card.sponsor.siteKey) : null}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {signsIn ? <SignInAdvanced proxy={props.loginProxy} /> : null}

      {step.kind === 'key' ? (
        <KeyForm
          key={step.service}
          service={serviceById(step.service)!}
          document={props.document}
          listsShown={props.keyListsShown === true}
          onSubmit={(input, settings) => props.onAddKey(step.service, input, settings)}
          onCancel={props.onClose}
        />
      ) : null}
    </Sheet>
  );
}

/** The login proxy of OAuth Login, as the advanced option of a sign-in. */
function SignInAdvanced({ proxy }: { proxy: LoginProxy }) {
  const { t } = useTranslation();
  const id = useId();
  const [touched, setTouched] = useState(false);
  const check = checkLoginProxyUrl(proxy.value);
  const showError = shouldShowLoginProxyError(proxy.value, {
    touched,
    rejectedValue: proxy.rejected,
  });
  const status =
    check.kind === 'empty'
      ? null
      : check.kind === 'invalid' || showError
        ? t('auth_login.login_proxy_status_invalid')
        : t('provimux.accounts.signin_proxy_status', {
            proxy: maskProxyUrl(check.kind === 'valid' ? check.url : proxy.value),
          });
  return (
    <div className={styles.signInAdvanced}>
      <AdvancedSettings
        caption={t('provimux.accounts.signin_advanced_caption')}
        status={status}
        defaultOpen={proxy.rejected !== null}
      >
        <div className={styles.keyForm}>
          <Input
            id={id}
            label={t('provimux.accounts.signin_proxy_label')}
            placeholder={t('auth_login.login_proxy_placeholder')}
            value={proxy.value}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            error={showError ? t('auth_login.login_proxy_invalid') : undefined}
            onBlur={() => setTouched(true)}
            onChange={(event) => proxy.onChange(event.target.value)}
          />
          <p className={styles.fieldHint}>{t('provimux.accounts.signin_proxy_hint')}</p>
        </div>
      </AdvancedSettings>
    </div>
  );
}
