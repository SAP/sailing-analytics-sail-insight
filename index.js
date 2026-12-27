/**
 * @format
 */

import '@react-native-firebase/app';

import {AppRegistry, ScrollView, Text} from 'react-native';
import {name as appName} from './app.json';

try { require('./src/helpers/globalErrorLogging').installGlobalErrorLogging(); } catch (_) {}

function BootErrorScreen({error}) {
    const msg = String(error?.message ?? error);
    const stack = String(error?.stack ?? '');
    return (
        <ScrollView contentContainerStyle={{padding: 16}}>
            <Text style={{fontSize: 16, fontWeight: 'bold', marginBottom: 8}}>
                Boot error
            </Text>
            <Text selectable style={{marginBottom: 8}}>{msg}</Text>
            <Text selectable>{stack}</Text>
        </ScrollView>
    );
}

const getApp = () => {
    try {
        // IMPORTANT: require inside try/catch so top-level errors surface
        return require('./src/App').default;
    } catch (e) {
        try { void require('./src/helpers/globalErrorLogging').logStartupError(e); } catch (_) {}
        console.error('Boot error', e, e?.stack);
        return () => <BootErrorScreen error={e} />;
    }

};
AppRegistry.registerComponent('sap_sailing_insight', getApp);
