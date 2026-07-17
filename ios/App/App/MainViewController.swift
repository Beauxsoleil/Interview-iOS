import Capacitor
import UIKit

/// Registers the app-local InterviewNative plugin with the Capacitor bridge.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(InterviewNativePlugin())
    }
}
