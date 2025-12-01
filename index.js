const express = require("express");
const cors = require("cors");
const app = express();
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const port = process.env.PORT || 3000;
const stripe = require('stripe')(process.env.STRIPE)

const crypto = require("crypto");

function generateTrackingId() {
    const prefix = "PRCL"; // your brand prefix
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, ""); // YYYYMMDD
    const random = crypto.randomBytes(3).toString("hex").toUpperCase(); // 6-char random hex

    return `${prefix}-${date}-${random}`;
}




// middleWare
app.use(express.json());
app.use(cors());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.oyyjehq.mongodb.net/?appName=Cluster0`;

app.get("/", (req, res) => {
  res.send("disting disting");
});

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});
async function run() {
  try {
    await client.connect();
    const db = client.db("zap_shift-db");
    const parcelsCollection = db.collection("parcels");
    const paymentsCollection = db.collection('payments')

    // parcels Api

    app.get("/parcels", async (req, res) => {
      const query = {};
      const { email } = req.query;
      if (email) {
        query.senderEmail = email;
      }
      const options = { sort: { createAt: -1 } };
      const cursor = parcelsCollection.find(query, options);
      const result = await cursor.toArray();
      res.send(result);
    });

    app.get('/parcels/:id' , async (req , res) => {
      const id = req.params.id;
      const query = { _id : new ObjectId(id)}
      const result = await parcelsCollection.findOne(query)
      res.send(result)
    })


    app.post("/parcels", async (req, res) => {
      const parcel = req.body;
      parcel.createAt = new Date();
      const result = await parcelsCollection.insertOne(parcel);
      res.send(result);
    });

    app.delete("/parcels/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await parcelsCollection.deleteOne(query);
      res.send(result);
    });




    // payment apis 
      app.post('/create-checkout-session', async (req, res) => {
        const paymentInfo = req.body
        const amount = parseInt(paymentInfo.cost) * 100;
        const session = await stripe.checkout.sessions.create({
        line_items: [
          {
            price_data : {
              currency : "USD",
              unit_amount : amount,
              product_data : {
              name : paymentInfo.parcelName
              }
            },
            quantity: 1,
          },
        ],

        customer_email : paymentInfo.senderEmail,
        mode: 'payment',
        metadata : {
        parcelId : paymentInfo.parcelId,
        parcelName : paymentInfo.parcelName
        },
        success_url: `${process.env.SITE_DOMAIN}/dashboard/paymentSuccess?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.SITE_DOMAIN}/dashboard/paymentCancelled`,
      });
      res.send({url : session.url})
});


app.patch('/paymentSuccess' , async (req , res ) => {
    const sessionId = req.query.session_id
  console.log(sessionId)
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    

    const transactionId = session.payment_intent;
    const query = {transactionId : transactionId}
    const paymentExist = await paymentsCollection.findOne(query)
    if(paymentExist) {
      return res.send({message : "already Exist" ,
         transactionId,
         trackingId : paymentExist.trackingId
        })
    }


    const trackingId = generateTrackingId()

    if(session.payment_status === "paid") {
      const id = session.metadata.parcelId;
      const query = {_id : new ObjectId(id)};
      const update = {
        $set: {
          payment_status : "paid",
          trackingId: trackingId,
        }
      }
      const result = await parcelsCollection.updateOne(query,update)

      const payment = {
        amount:session.amount_total/100,
        currency:session.currency,
        customerEmail : session.customer_email,
        parcelId: session.metadata.parcelId,
        parcelName: session.metadata.parcelName,
        transactionId : session.payment_intent,
        paymentStatus : session.payment_status,
        paidAt: new Date(),
        trackingId: trackingId
        

      }
      
      if(session.payment_status === 'paid') {
        const paymentResult = paymentsCollection.insertOne(payment)
        res.send({success : true ,
          modifyParcel : result ,
          trackingId : trackingId,
          transactionId: session.payment_intent,
          paymentInfo : paymentResult,
          })
      }

    }


    res.send({success : false})
})


// payment related apis 

app.get('payments' , async (req , res ) => {
    const email = req.query.email;
    const query  = {}
    if(email) {
      query.customerEmail = email
    }
  const cursor = paymentsCollection.findOne(query)
  const result =  await cursor.toArray()
  res.send(result)
}
)






    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
  }
}
run().catch(console.dir);

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
