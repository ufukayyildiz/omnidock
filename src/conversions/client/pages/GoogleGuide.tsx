import { PageTitle } from '../ui';
import { eventsOrigin } from '../../shared/hosts';
export default function GoogleGuide() {
  return <>
    <PageTitle eyebrow="GOOGLE ADS / API" title="Google Ads API guide" description="Connect your own Google Ads account, source website and conversion action." />
    <section className="panel"><div className="panel-body">
      <h2>1. Prepare Google Ads</h2><p>Create or select a conversion action in your Google Ads account. Confirm customer data terms and the required conversion settings for your chosen operation. Keep the customer ID and conversion action ID.</p>
      <h2>2. Configure OAuth</h2><p>Create an OAuth client in a Google Cloud project. Obtain a refresh token from a user authorized for the Ads account. Add the OAuth client, refresh token and developer token under Google Ads → Keys. OmniDock encrypts these credentials using your Worker’s ENCRYPTION_KEY.</p>
      <h2>3. Connect the source</h2><p>Add your website under Data sources. Sync conversion actions, then create a Google connection and map event names to the correct conversion actions. Match browser and server transaction IDs when using web enhancement.</p>
      <h2>4. Validate, then send</h2><p>Send consented events from your own backend to <code>{eventsOrigin(location.origin)}/api/v1/events</code> using a source-specific API key. Begin with <code>validate_only: true</code>. Remove it for delivery. Check event records and the Google Ads destination separately; local acceptance does not prove attribution.</p>
      <h2>Supported operations</h2><p>Web enhancement, lead delivery through Data Manager, value restatement and retraction. Click identifiers and consent fields must describe the actual visitor and actual consent.</p>
      <p><a href="https://developers.google.com/google-ads/api/docs/conversions/overview" target="_blank" rel="noreferrer">Google Ads conversion documentation</a> · <a href="https://developers.google.com/data-manager/api" target="_blank" rel="noreferrer">Data Manager API</a></p>
    </div></section>
  </>;
}
