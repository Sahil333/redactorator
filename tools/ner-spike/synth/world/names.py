"""Name parts, written for this spike. No name is copied from a real document,
an electoral roll or a client list: people are composed from these given names
and surnames, so a full name matching a real person is chance. Surnames tied to
one very famous person are left out on purpose.

Everything is plain ASCII, as tax forms and e-filed returns print names.
"""

from __future__ import annotations


def w(text: str) -> tuple[str, ...]:
    """Words of a list. An underscore stands for a space inside one name."""
    return tuple(word.replace("_", " ") for word in text.split())


# ---------------------------------------------------------------- United States

US = {
    "us-anglo": {
        "m": w("James Robert William Thomas Charles Daniel Matthew Andrew Brian Kevin Scott Gregory Douglas Russell Clayton Wyatt Garrett Preston Emmett Silas Thaddeus Barnaby Ellis Graham"),
        "f": w("Mary Patricia Jennifer Elizabeth Susan Karen Nancy Sarah Emily Megan Heather Lauren Abigail Claire Margaret Eleanor Harriet Beatrice Opal Winifred Tamsin Marigold Delaney Paige"),
        "last": w(
            "Smith Johnson Miller Davis Anderson Taylor Moore Clark Walker Hall Baker Campbell Mitchell Carter Phillips Parker Collins Stewart Morris "
            "Hartwell Whitaker Prescott Holloway Fairbanks Ashcombe Thornbury Pemberton Lockridge Winslow Abernathy Kirkpatrick Fitzgerald DeWitt "
            "O'Brien O'Malley McAllister MacGregor Van_Der_Berg St._James"
        ),
    },
    "us-hispanic": {
        "m": w("Jose Juan Luis Carlos Miguel Jorge Francisco Alejandro Ricardo Eduardo Javier Raul Hector Sergio Ernesto Gustavo Ignacio Rogelio Fidel Anselmo Baltazar Leandro"),
        "f": w("Maria Guadalupe Rosa Ana Carmen Elena Lucia Sofia Isabel Gabriela Veronica Adriana Yolanda Esperanza Marisol Xiomara Itzel Araceli Milagros Consuelo Dolores Paloma"),
        "last": w(
            "Garcia Rodriguez Martinez Hernandez Lopez Gonzalez Perez Sanchez Ramirez Torres Flores Rivera Gomez Diaz Morales Ortiz Gutierrez Chavez "
            "Mendoza Castillo Vargas Delgado Zamora Villanueva Echeverria Ybarra Quintanilla Arredondo Bustamante Olivares "
            "de_la_Cruz del_Rio de_Leon de_los_Santos De_La_Fuente"
        ),
    },
    "us-african-american": {
        "m": w("DeShawn Jamal Tyrone Darnell Malik Terrence Marquis Andre Darius Kendrick Jermaine Lamar Reginald Cedric Isaiah Xavier Marcus Antoine Demetrius Rashad Tremaine Cornell"),
        "f": w("Latoya Aaliyah Keisha Tamika Shanice Ebony Imani Jasmine Monique Lakisha Tiana Nia Zaria Kiara Precious Destiny Chantel Ayana Deja Simone Renita Yolanda"),
        "last": w("Washington Jefferson Jackson Williams Brown Robinson Harris Thompson Banks Booker Coleman Dorsey Gaines Hawkins Mosley Pettway Rucker Tolliver Witherspoon Broadnax Gadsden Singleton Fontenot Batiste Charles Glover"),
    },
    "us-south-asian": {
        "m": w("Anil Rajesh Sanjay Vikram Arjun Rohan Nikhil Kiran Imran Faisal Harpreet Suresh Ashwin Varun"),
        "f": w("Priya Anjali Neha Pooja Kavita Sunita Meera Divya Ayesha Simran Lakshmi Nandini Shreya Tanvi"),
        "last": w("Patel Shah Gupta Sharma Singh Reddy Iyer Nair Rao Khan Chaudhry Desai Mehta Banerjee Krishnan Subramanian Venkataraman Ahluwalia Bhattacharya Raman Kulkarni Hussain"),
    },
    "us-arabic": {
        "m": w("Omar Yusuf Khalid Tariq Hassan Ibrahim Mustafa Karim Samir Nabil Faisal Zaid Bilal Hamza"),
        "f": w("Fatima Layla Aisha Mariam Noor Zainab Huda Rania Salma Yasmin Amira Dalia Samira Hanan"),
        "last": w("Haddad Khoury Nasser Mansour Saleh Hamdan Aziz Farouk Darwish Qureshi Abdullah Rahman Suleiman Bakr Al-Farsi Al-Masri El-Amin El-Sayed Abu-Ghazaleh Abdel-Rahman Bin_Saeed"),
    },
    "us-eastern-european": {
        "m": w("Dmitri Sergei Andrei Mikhail Aleksandr Pavel Piotr Krzysztof Tomasz Bogdan Zoltan Laszlo Vaclav Milos Dragan Oleksandr Taras Radu"),
        "f": w("Katarzyna Agnieszka Malgorzata Oksana Svetlana Natalia Irina Yelena Zuzana Jadwiga Ludmila Milena Ioana Daria Bozena Halyna"),
        "last": w("Kowalski Nowak Wojciechowski Kaczmarek Zielinski Szymanski Volkov Sokolov Kuznetsov Shevchenko Kovalenko Bondarenko Petrovic Jovanovic Horvat Novak Dvorak Svoboda Popescu Ionescu Nagy Szabo Wisniewski Przybylski Brzezinski Krzyzanowski"),
    },
    "us-west-african": {
        "m": w("Chinedu Emeka Obinna Oluwaseun Babatunde Adebayo Kwame Kofi Kwabena Yaw Mamadou Ousmane Sekou Tunde Ifeanyi Nnamdi"),
        "f": w("Adaeze Ngozi Chioma Nkechi Folake Yetunde Abena Akosua Ama Efua Aminata Fatoumata Mariama Kadiatou Titilayo Oluwakemi"),
        "last": w("Okafor Nwosu Eze Okonkwo Adeyemi Ogunleye Balogun Olatunji Adebayo Mensah Owusu Boateng Asante Appiah Diallo Traore Keita Camara Sesay Kamara Jalloh Okoro Onyekachi Ekwueme"),
    },
}

# East Asian names come in three shapes, so they are kept apart.
US_EAST_ASIAN = {
    "chinese": {
        "m": w("Wei Jun Hao Lei Ming Jian Yong Bo Zhiwei Xiaoming Guoqiang Jianhua"),
        "f": w("Li Na Fang Xiu Mei Yan Jing Hui Xiaoli Yuting Meiling Xiuying"),
        "last": w("Wang Li Zhang Liu Chen Yang Huang Zhao Wu Zhou Xu Sun Ouyang Szeto Kwok Leung"),
    },
    "vietnamese": {
        "m": w("Minh Tuan Hung Duc Quang Thanh Khoa Bao"),
        "f": w("Lan Huong Mai Linh Thuy Ngoc Trang Phuong"),
        "last": w("Nguyen Tran Le Pham Hoang Huynh Phan Vu Vo Dang Bui Do"),
    },
    "korean": {
        "m": w("Min-jun Seo-jun Ji-ho Hyun-woo Dong-hyun Sung-min Jae-won Tae-yang"),
        "f": w("Seo-yeon Ji-woo Ha-eun Min-seo Soo-jin Eun-ji Hye-jin Yu-na"),
        "last": w("Kim Lee Park Choi Jung Kang Cho Yoon Jang Lim Han Shin"),
    },
    "western": {"m": w("Kevin Jason Daniel Vincent Eric Andrew"), "f": w("Michelle Grace Amy Cindy Helen Jessica")},
}

US_SUFFIXES = w("Jr. Jr. Sr. II III IV")
US_MIDDLE = {
    "m": w("Alan Lee Ray Dean Wayne Joseph Edward Michael Cole Reid Tobias Augustus"),
    "f": w("Ann Marie Lynn Rose Jean Louise Grace Kay Renee Faye Josephine Mae"),
}

# ------------------------------------------------------------------------ India

IN_HINDI = {
    "m": w("Rajesh Suresh Ramesh Mahesh Dinesh Rakesh Mukesh Sunil Anil Vinod Ashok Manoj Sanjay Vijay Ajay Deepak Pankaj Alok Arvind Brijesh Shailendra Awadhesh Omprakash Ramnaresh Lalit Naveen"),
    "f": w("Sunita Anita Kavita Savita Rekha Seema Poonam Neelam Kiran Asha Usha Pushpa Shanti Geeta Meena Archana Vandana Rashmi Shweta Pooja Nisha Babita Sarita Kusum"),
    "mid_m": w("Kumar Kumar Kumar Chand Prasad Lal Nath Prakash Narayan Shankar Mohan Dutt"),
    "mid_f": w("Kumari Kumari Devi Devi Rani Bala"),
    "last": w("Sharma Verma Gupta Agarwal Mishra Tiwari Pandey Dubey Shukla Tripathi Srivastava Yadav Chauhan Rathore Saxena Jain Bansal Goyal Mittal Rastogi Chaturvedi Upadhyay Bhardwaj Kushwaha Maurya Jaiswal"),
}
IN_PUNJABI = {
    "m": w("Amit Rohit Vikas Gaurav Karan Varun Tarun Nitin Mohit Sumit Kunal Pawan"),
    "f": w("Neha Ritu Shilpa Monika Preeti Sonia Jyoti Mamta Ruchi Sapna Komal Divya"),
    "last": w("Khanna Kapoor Malhotra Arora Bhatia Chopra Sethi Mehra Dhawan Sachdeva Chawla Bedi"),
}
IN_SIKH = {
    "given": w("Harpreet Gurpreet Manpreet Jaspreet Sukhwinder Balwinder Kulwinder Amarjit Harjinder Ravinder Navjot Simranjit Gurleen Jasleen Paramjit Rajwinder"),
    "last": w("Sandhu Gill Dhillon Sidhu Grewal Brar Randhawa Bajwa Mann Sohal Cheema Virk"),
}

IN_GUJARATI = {
    "m": w("Jignesh Hitesh Nilesh Paresh Bhavesh Ketan Chirag Mehul Dharmesh Kalpesh Jayesh Alpesh Tushar Hardik"),
    "f": w("Hetal Bhavna Jagruti Komal Dipti Falguni Mittal Urmila Kinjal Pinal Jalpa Daksha Hansa Nimisha"),
    "father": w("Rameshbhai Sureshbhai Kantilal Babubhai Mohanlal Jayantilal Natwarlal Chimanlal Maganbhai Dahyabhai Ishwarbhai Govindbhai"),
    "last": w("Patel Shah Mehta Desai Joshi Trivedi Parekh Dave Vyas Bhatt Pandya Thakkar Solanki Parmar Rathod Kothari Sanghvi Doshi Vora Zaveri Amin Raval"),
}
IN_MARATHI = {
    "m": w("Sachin Prakash Vinayak Shrikant Mangesh Santosh Ganesh Nitin Amol Sagar Yogesh Sandeep Makarand Hemant"),
    "f": w("Sunanda Vaishali Madhuri Ashwini Swati Rupali Manisha Pallavi Smita Varsha Snehal Tejaswini Mrunal Sayali"),
    "father": w("Vithal Ramchandra Dattatray Shankar Baburao Vasant Pandurang Shivaji Balkrishna Narayan Tukaram Eknath"),
    "last": w("Kulkarni Deshpande Joshi Patil Pawar Shinde Jadhav More Gaikwad Chavan Bhosale Kale Deshmukh Phadke Gokhale Sathe Kelkar Apte Salunkhe Wagh Sawant Kadam"),
}

IN_TAMIL = {
    "m": w("Ramasamy Murugan Senthil Karthik Saravanan Venkatesh Balaji Prabhu Anand Vignesh Selvam Kumaravel Palanisamy Thirumalai Rajendran Shanmugam Subramanian Natarajan Gopal Mani Senthil_Kumar Arun_Kumar Vijay_Anand"),
    "f": w("Meenakshi Lakshmi Saraswathi Kavitha Revathi Vijaya Selvi Tamilselvi Bhuvaneswari Kalaivani Muthulakshmi Padma Vasanthi Jayanthi Gomathi Anitha Sudha Malathi"),
    "father": w("Karuppiah Muthusamy Perumal Arumugam Chinnasamy Ponnusamy Rangasamy Govindan Krishnan Sundaram Velu Kandasamy Ramalingam Marimuthu Narayanan"),
    "village": w("Thanjavur Madurai Kumbakonam Tirunelveli Salem Erode Karur Dindigul"),
}

IN_TELUGU = {
    "family": w("Gudipati Chintalapudi Vemulapalli Pasupuleti Tummala Kandula Bollineni Yerramsetti Maddineni Kothapalli Gorantla Nallamothu Peddireddy Vangala Chilukuri Mandava Polavarapu Devarakonda Thotakura Surapaneni Jasti Kolli Garikapati"),
    "m": w("Venkata_Ramana Srinivasa_Rao Naga_Raju Siva_Prasad Rama_Krishna Venkateswara_Rao Satyanarayana Subba_Rao Ravi_Teja Sai_Kiran Hari_Babu Koteswara_Rao Anjaneyulu Chandra_Sekhar"),
    "f": w("Lakshmi_Devi Padmavathi Sita_Mahalakshmi Vijaya_Lakshmi Naga_Mani Aruna_Kumari Swarna_Latha Sri_Devi Rajeswari Anuradha Bhagya_Lakshmi Uma_Maheswari Jhansi_Rani Sailaja"),
}

IN_KANNADA = {
    "m": w("Nagaraj Manjunath Basavaraj Shivakumar Ravindra Mahadev Girish Raghavendra Lokesh Chandrashekar Shankarappa Mallikarjun"),
    "f": w("Shobha Geetha Jayamma Lakshmamma Roopa Savitha Pushpalatha Vani Nirmala Shylaja Bhagyamma Sumithra"),
    "father": w("Siddappa Rangaiah Thimmaiah Krishnappa Hanumanthappa Basappa Narasimhaiah Venkataramana"),
    "place": w("Hosahalli Mysore Hassan Dharwad Bellary Tumkur Shimoga Mandya Channapatna Kollegal"),
    "last": w("Gowda Hegde Shetty Rao Bhat Kamath Pai Naik Murthy Reddy"),
}
IN_MALAYALAM = {
    "m": w("Rajan Biju Shaji Unnikrishnan Gopakumar Sreekumar Jayakrishnan Pradeep Sasidharan Madhavan Ajith Vinod"),
    "f": w("Sreeja Bindu Sindhu Deepa Lekha Remya Sreelatha Shobhana Ambika Girija Priyamvada Anitha"),
    "father": w("Kuttan Velayudhan Gopalan Raghavan Balakrishnan Kunjuraman Damodaran Parameswaran"),
    "place": w("Puthenpurayil Kizhakkethil Thottathil Vadakkekara Parambil Mundakkal Chirayil Kallarackal Thekkedath Valiyaveettil"),
    "last": w("Nair Menon Pillai Kurup Warrier Nambiar Panicker Varma"),
}

# Surnames with a second common spelling of the same name. The same spelling twice means none.
IN_BENGALI = {
    "m": w("Subrata Debasish Anirban Partha Arindam Kaushik Abhijit Tapas Sumanta Dipankar Indranil Prosenjit Swapan Sourav"),
    "f": w("Moumita Sharmistha Paromita Sudeshna Anindita Debjani Mitali Rupa Shampa Tanushree Jhuma Kakoli Madhumita Ipsita"),
    "last": (
        ("Mukherjee", "Mukhopadhyay"), ("Banerjee", "Bandyopadhyay"), ("Chatterjee", "Chattopadhyay"), ("Ganguly", "Gangopadhyay"),
        ("Bose", "Basu"), ("Roy", "Ray"), ("Dutta", "Datta"), ("Chakraborty", "Chakrabarti"), ("Ghosh", "Ghose"), ("Sengupta", "Sen Gupta"),
        ("Bhattacharya", "Bhattacharjee"), ("Majumdar", "Mazumder"), ("Mitra", "Mittra"), ("Saha", "Shaha"), ("Biswas", "Biswash"), ("Das", "Dass"),
    ),  # fmt: skip
}
IN_ODIA = {
    "m": w("Bijay Prasanta Sudhir Manoranjan Debendra Pradipta Sarat Niranjan Bikash Rabindra"),
    "f": w("Sasmita Itishree Lopamudra Mamata Sanjukta Pratima Sabita Minati Gitanjali Swarnalata"),
    "last": (
        ("Mohanty", "Mahanty"), ("Pattnaik", "Patnaik"), ("Sahoo", "Sahu"), ("Dash", "Das"), ("Behera", "Behura"), ("Nayak", "Naik"),
        ("Rout", "Raut"), ("Mishra", "Misra"), ("Pradhan", "Pradhan"), ("Swain", "Swain"), ("Jena", "Jena"), ("Panda", "Panda"),
    ),  # fmt: skip
}
IN_ASSAMESE = {
    "m": w("Bhaskar Pranjal Hemanta Jyotirmoy Nabajyoti Rupam Manash Pallab Diganta Dhrubajyoti"),
    "f": w("Rimjhim Barnali Junmoni Dipali Mridusmita Anamika Bornali Nibedita Priyanka Gitashree"),
    "last": (
        ("Bora", "Borah"), ("Baruah", "Barua"), ("Saikia", "Saikiya"), ("Phukan", "Phookan"), ("Bezbaruah", "Bezbarua"), ("Sarma", "Sharma"),
        ("Talukdar", "Talukder"), ("Bordoloi", "Bardoloi"), ("Gogoi", "Gogoi"), ("Kalita", "Kalita"), ("Deka", "Deka"), ("Hazarika", "Hazarika"),
    ),  # fmt: skip
}

IN_MUSLIM = {
    "m": w("Imran Arif Salim Irfan Aslam Javed Nadeem Shakeel Wasim Zubair Rizwan Faizan Anwar Iqbal Sajid Tanveer"),
    "prefix": w("Mohammed Mohammed Md. Mohd. Mohammad Syed Shaikh Sheikh"),
    "abdul": w("Rahim Karim Majid Qadir Sattar Hameed Rashid Wahab"),
    "f": w("Ayesha Fatima Nasreen Shabana Rukhsana Zainab Shaheen Farzana Tabassum Noorjahan Salma Reshma Yasmeen Nazia"),
    "f_last": w("Begum Bi Khatoon Bano Parveen Sultana"),
    "last": w("Khan Ansari Siddiqui Qureshi Shaikh Hussain Ahmed Ali Pathan Mirza Baig Farooqui Naqvi Rizvi Chaudhary Mansoori Momin Kazi"),
}
IN_CHRISTIAN = {
    "m": w("Joseph Anthony Thomas George John Francis Peter Sebastian Xavier Dominic Lawrence Agnelo Savio Melwyn Clifford Roshan"),
    "f": w("Maria Philomena Reena Mary Teresa Annie Rosy Lourdes Gracy Sheela Flavia Jacintha Celine Dulcine Sharon Anita"),
    "last": w("D'Souza Fernandes Pereira Rodrigues D'Costa Gomes Lobo Pinto Menezes Mascarenhas Noronha Carvalho D'Mello Sequeira Fonseca Coutinho Mathew Varghese Kurian Chacko Philip Abraham Cherian Kuruvilla Oommen"),
}
IN_PARSI = {
    "m": w("Rustom Farokh Khushroo Cyrus Jehangir Darius Hormuz Nariman Percy Sohrab Adil Zubin"),
    "f": w("Zarine Dinaz Shirin Khorshed Perin Freny Dilnavaz Havovi Tehmina Meher Aban Roshan"),
    "last": w("Daruwala Contractor Batliwala Engineer Mistry Irani Dastur Vakil Kapadia Sethna Bharucha Merchant Screwvala Sodawaterwala Doctor Bilimoria Cama Kanga"),
}
